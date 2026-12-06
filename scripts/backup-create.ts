// Creates an encrypted backup.
//
//   npm run backup:create -- [output-directory] [--env <file>] [--keep-days <n>]
//
// Needs DATABASE_URL_BACKUP (read-only backup role) and BACKUP_AGE_RECIPIENTS (comma-separated age1… keys).
// --env reads them from a file first (for example the hosted database's settings in .local/), so they
// win over .env.local. --keep-days deletes this tool's backups older than n days from the output
// directory after a successful backup (the privacy notice promises 30).
import { mkdirSync, readdirSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import postgres from "postgres";
import { createBackup } from "./lib/backup-lib";
import { loadEnv, requireEnv } from "./lib/env";

const args = process.argv.slice(2);
const flag = (name: string) => { const i = args.indexOf(name); return i > -1 ? args[i + 1] : undefined; };
const envFile = flag("--env");
const keepDays = flag("--keep-days") === undefined ? undefined : Number(flag("--keep-days"));
if (keepDays !== undefined && !(Number.isInteger(keepDays) && keepDays >= 1)) throw new Error("--keep-days must be a whole number of days, 1 or more.");
const positional = args.filter((a, i) => !a.startsWith("--") && !["--env", "--keep-days"].includes(args[i - 1] ?? ""));

if (envFile) process.loadEnvFile(envFile);
loadEnv();
const recipients = (process.env.BACKUP_AGE_RECIPIENTS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
if (recipients.length === 0) throw new Error("BACKUP_AGE_RECIPIENTS is empty: add the public key (age1…).");
if (recipients.some((r) => !r.startsWith("age1"))) throw new Error("BACKUP_AGE_RECIPIENTS must contain public keys (age1…), never private keys.");
const outDir = path.resolve(positional[0] ?? path.join(".local", "backups"));
mkdirSync(outDir, { recursive: true });

const { ciphertext, manifest } = await createBackup(requireEnv("DATABASE_URL_BACKUP"), recipients);
const stamp = manifest.created_at.replace(/[:.]/g, "-");
const file = path.join(outDir, `hub-backup-${stamp}.age`);
writeFileSync(file, ciphertext);
writeFileSync(`${file}.manifest.json`, JSON.stringify({ ...manifest, encrypted_bytes: ciphertext.length }, null, 2));
const rows = manifest.tables.reduce((n, t) => n + t.rows, 0);
console.log(`${new Date().toISOString()} Encrypted backup written: ${file} (${ciphertext.length} bytes, ${manifest.tables.length} tables, ${rows} rows, migration ${manifest.migration})`);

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

// Old backups: delete only files this tool made (hub-backup-*.age and their manifests).
if (keepDays !== undefined) {
  const cutoff = Date.now() - keepDays * 86_400_000;
  let removed = 0;
  for (const name of readdirSync(outDir)) {
    if (!/^hub-backup-.*\.age(\.manifest\.json)?$/.test(name)) continue;
    const full = path.join(outDir, name);
    if (full === file || full === `${file}.manifest.json`) continue;
    if (statSync(full).mtimeMs < cutoff) { unlinkSync(full); removed++; }
  }
  if (removed) console.log(`Deleted ${removed} file(s) older than ${keepDays} days.`);
}
