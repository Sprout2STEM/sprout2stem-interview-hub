// Encrypted logical backups (data only). The schema itself comes from the migrations, so a backup
// records the migration level it was taken at and can only be restored into a database migrated to
// the same level.
//
// Format: gzip(JSON { manifest, tables: { "schema.table": base64(COPY text) } }), encrypted with age
// (X25519) to one or more public keys. The private key never touches this repository, the app, or
// the database — see docs/OPERATIONS_RUNBOOK.md.
import { createHash, createHmac } from "node:crypto";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { gunzipSync, gzipSync } from "node:zlib";
import { Decrypter, Encrypter } from "age-encryption";
import postgres from "postgres";

export const FORMAT = "sprout2stem-hub-backup-v1";

export interface Manifest {
  format: string;
  created_at: string;
  migration: string;
  tables: { name: string; rows: number; sha256: string }[];
}

async function tableList(sql: postgres.Sql): Promise<string[]> {
  const rows = await sql<{ name: string }[]>`
    select schemaname || '.' || tablename as name from pg_tables
    where schemaname in ('hub_auth', 'hub') order by schemaname, tablename`;
  return rows.map((r) => r.name);
}

async function readAll(stream: NodeJS.ReadableStream): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const c of stream) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c as string));
  return Buffer.concat(chunks);
}

export async function createBackup(backupUrl: string, recipients: string[]): Promise<{ ciphertext: Uint8Array; manifest: Manifest }> {
  if (recipients.length === 0) throw new Error("At least one age public key (age1…) is required.");
  const sql = postgres(backupUrl, { max: 1, onnotice: () => {} });
  try {
    return await sql.begin("isolation level repeatable read read only", async (tx) => {
      const [m] = await tx<{ name: string }[]>`select name from hub_meta.schema_migrations order by name desc limit 1`;
      const tables: Record<string, string> = {};
      const manifest: Manifest = { format: FORMAT, created_at: new Date().toISOString(), migration: m?.name ?? "none", tables: [] };
      for (const name of await tableList(tx as unknown as postgres.Sql)) {
        const [schema, table] = name.split(".");
        const data = await readAll(await tx.unsafe(`copy "${schema}"."${table}" to stdout`).readable());
        const rows = data.length === 0 ? 0 : data.toString("utf8").split("\n").filter(Boolean).length;
        tables[name] = data.toString("base64");
        manifest.tables.push({ name, rows, sha256: createHash("sha256").update(data).digest("hex") });
      }
      const plain = gzipSync(Buffer.from(JSON.stringify({ manifest, tables })));
      const enc = new Encrypter();
      for (const r of recipients) enc.addRecipient(r);
      return { ciphertext: await enc.encrypt(plain), manifest };
    });
  } finally {
    await sql.end();
  }
}

export async function decryptBackup(ciphertext: Uint8Array, identity: string): Promise<{ manifest: Manifest; tables: Record<string, string> }> {
  const dec = new Decrypter();
  dec.addIdentity(identity.trim());
  const plain = await dec.decrypt(ciphertext);
  const parsed = JSON.parse(gunzipSync(Buffer.from(plain)).toString("utf8")) as { manifest: Manifest; tables: Record<string, string> };
  if (parsed.manifest.format !== FORMAT) throw new Error("Not a Sprout2STEM Interview Hub backup.");
  for (const t of parsed.manifest.tables) {
    const sha = createHash("sha256").update(Buffer.from(parsed.tables[t.name] ?? "", "base64")).digest("hex");
    if (sha !== t.sha256) throw new Error(`Checksum mismatch for ${t.name}; the backup is damaged.`);
  }
  return parsed;
}

export interface RestoreSummary {
  tables: number;
  rows: number;
  tombstonesApplied: number;
  subjectsScrubbed: number;
}

/**
 * Restores into a database migrated to the SAME level. Existing hub data in the target is replaced.
 * Before anything is replaced, tombstones already present in the target are kept, and after loading,
 * every applicant whose tombstone appears (backup, target, or the supplied list) is deleted again.
 */
export async function restoreBackup(opts: {
  adminUrl: string; ciphertext: Uint8Array; identity: string; tombstonePepper: string; extraTombstones?: string[];
}): Promise<RestoreSummary> {
  const { manifest, tables } = await decryptBackup(opts.ciphertext, opts.identity);
  const sql = postgres(opts.adminUrl, { max: 1, onnotice: () => {} });
  try {
    const [m] = await sql<{ name: string }[]>`select name from hub_meta.schema_migrations order by name desc limit 1`;
    if (m?.name !== manifest.migration) {
      throw new Error(`Target database is at migration ${m?.name ?? "none"}, backup was taken at ${manifest.migration}. Migrate the target to the same level first.`);
    }
    const targetTables = await tableList(sql);
    const missing = manifest.tables.filter((t) => !targetTables.includes(t.name));
    if (missing.length) throw new Error(`Target is missing tables: ${missing.map((t) => t.name).join(", ")}`);

    return await sql.begin(async (tx) => {
      const existing = (await tx<{ subject_hash: string }[]>`select subject_hash from hub.deletion_tombstones`).map((r) => r.subject_hash);
      await tx.unsafe(`set local session_replication_role = replica`);
      await tx.unsafe(`truncate ${targetTables.map((t) => t.split(".").map((p) => `"${p}"`).join(".")).join(", ")} cascade`);
      let rows = 0;
      for (const t of manifest.tables) {
        const data = Buffer.from(tables[t.name] ?? "", "base64");
        if (data.length === 0) continue;
        const [schema, table] = t.name.split(".");
        const writable = await tx.unsafe(`copy "${schema}"."${table}" from stdin`).writable();
        await pipeline(Readable.from([data]), writable);
        rows += t.rows;
      }
      await tx.unsafe(`set local session_replication_role = origin`);
      // Every auto-numbered column (activity log, call messages, applicant IDs…) continues after the
      // highest restored value, so new rows can't collide with restored ones.
      const numbered = await tx<{ tbl: string; col: string }[]>`
        select format('%I.%I', table_schema, table_name) as tbl, column_name as col from information_schema.columns
        where table_schema in ('hub', 'hub_auth') and (is_identity = 'YES' or column_default like 'nextval(%')`;
      for (const n of numbered) {
        await tx.unsafe(`select setval(pg_get_serial_sequence('${n.tbl}', '${n.col}'), coalesce((select max("${n.col}") from ${n.tbl}), 0) + 1, false)`);
      }

      const fromBackup = (await tx<{ subject_hash: string }[]>`select subject_hash from hub.deletion_tombstones`).map((r) => r.subject_hash);
      const all = new Set([...fromBackup, ...existing, ...(opts.extraTombstones ?? [])]);
      for (const h of all) await tx`insert into hub.deletion_tombstones (subject_hash) values (${h}) on conflict do nothing`;
      let scrubbed = 0;
      for (const u of await tx<{ id: string }[]>`select id from hub_auth.users`) {
        const h = createHmac("sha256", opts.tombstonePepper).update(`subject:${u.id}`).digest("hex");
        if (all.has(h)) {
          await tx`select hub.scrub_restored_subject(${u.id}, ${h})`;
          scrubbed++;
        }
      }
      return { tables: manifest.tables.length, rows, tombstonesApplied: all.size, subjectsScrubbed: scrubbed };
    });
  } finally {
    await sql.end();
  }
}
