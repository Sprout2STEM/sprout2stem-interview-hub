// Restores an encrypted backup into a database migrated to the same level.
// Usage: npm run backup:restore -- <backup.age> <identity-file> [tombstones.txt]
// The identity file holds the private key and must live outside the repository (delete it afterwards).
// Uses DATABASE_URL_ADMIN as the restore target and TOMBSTONE_PEPPER to re-apply deletions.
import { readFileSync } from "node:fs";
import { restoreBackup } from "./lib/backup-lib";
import { loadEnv, requireEnv } from "./lib/env";

loadEnv();
const [file, identityFile, tombstoneFile] = process.argv.slice(2);
if (!file || !identityFile) {
  console.error("Usage: npm run backup:restore -- <backup.age> <identity-file> [tombstones.txt]");
  process.exit(1);
}
const extra = tombstoneFile ? readFileSync(tombstoneFile, "utf8").split(/\s+/).filter((l) => /^[0-9a-f]{64}$/.test(l)) : [];
const summary = await restoreBackup({
  adminUrl: requireEnv("DATABASE_URL_ADMIN"),
  ciphertext: readFileSync(file),
  identity: readFileSync(identityFile, "utf8"),
  tombstonePepper: requireEnv("TOMBSTONE_PEPPER"),
  extraTombstones: extra,
});
console.log(`Restored ${summary.rows} rows into ${summary.tables} tables. ${summary.tombstonesApplied} tombstones checked, ${summary.subjectsScrubbed} deleted applicants re-scrubbed.`);
console.log("Next: run the verification checklist in docs/OPERATIONS_RUNBOOK.md and securely delete the identity file.");
