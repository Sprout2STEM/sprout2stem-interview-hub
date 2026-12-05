// Creates an encrypted backup. Usage: npm run backup:create -- [output-directory]
// Needs DATABASE_URL_BACKUP (read-only backup role) and BACKUP_AGE_RECIPIENTS (comma-separated age1… keys).
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import postgres from "postgres";
import { createBackup } from "./lib/backup-lib";
import { loadEnv, requireEnv } from "./lib/env";

loadEnv();
const recipients = (process.env.BACKUP_AGE_RECIPIENTS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
if (recipients.some((r) => !r.startsWith("age1"))) throw new Error("BACKUP_AGE_RECIPIENTS must contain public keys (age1…), never private keys.");
const outDir = path.resolve(process.argv[2] ?? path.join(".local", "backups"));
mkdirSync(outDir, { recursive: true });

const { ciphertext, manifest } = await createBackup(requireEnv("DATABASE_URL_BACKUP"), recipients);
const stamp = manifest.created_at.replace(/[:.]/g, "-");
const file = path.join(outDir, `hub-backup-${stamp}.age`);
writeFileSync(file, ciphertext);
writeFileSync(`${file}.manifest.json`, JSON.stringify({ ...manifest, encrypted_bytes: ciphertext.length }, null, 2));
const rows = manifest.tables.reduce((n, t) => n + t.rows, 0);
console.log(`Encrypted backup written: ${file} (${ciphertext.length} bytes, ${manifest.tables.length} tables, ${rows} rows, migration ${manifest.migration})`);

// Record the run (no data) so the Hub's System page shows the last backup.
if (process.env.DATABASE_URL_JOBS) {
  const jobs = postgres(process.env.DATABASE_URL_JOBS, { max: 1, onnotice: () => {} });
  for (const { id } of await jobs<{ id: string }[]>`select id from hub.chapters`) {
    await jobs.begin(async (tx) => {
      await tx`select set_config('app.chapter_id', ${id}, true), set_config('app.actor_kind', 'system', true)`;
      await tx`insert into hub.backup_runs (chapter_id, kind, status, summary) values (${id}, 'backup', 'succeeded', ${tx.json({ tables: manifest.tables.length, rows, migration: manifest.migration, bytes: ciphertext.length })})`;
    });
  }
  await jobs.end();
}
