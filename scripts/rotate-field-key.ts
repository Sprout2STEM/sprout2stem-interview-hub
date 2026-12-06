// Re-encrypts every encrypted field with the current FIELD_ENCRYPTION_KEY.
// Procedure (runbook → "Keys and secrets"):
//   1. In hosting, set FIELD_ENCRYPTION_KEY_PREVIOUS to the old key and FIELD_ENCRYPTION_KEY to a new
//      one, then redeploy. The app now writes with the new key and can read both.
//   2. On an officer's computer with the same two keys and DATABASE_URL_ADMIN:
//        npm run keys:rotate-field -- --dry-run     (reports what would change)
//        npm run keys:rotate-field                  (does it; safe to repeat)
//   3. Remove FIELD_ENCRYPTION_KEY_PREVIOUS from hosting and redeploy. Keep the old key in the
//      password manager until the backups that used it have expired.
import { fieldKeyFromBase64 } from "../src/lib/crypto";
import { loadEnv, requireEnv } from "./lib/env";
import { rotateFieldKey } from "./lib/rotate-lib";

loadEnv();
const dryRun = process.argv.includes("--dry-run");
const current = fieldKeyFromBase64(requireEnv("FIELD_ENCRYPTION_KEY"));
const previous = fieldKeyFromBase64(requireEnv("FIELD_ENCRYPTION_KEY_PREVIOUS"), "FIELD_ENCRYPTION_KEY_PREVIOUS");
if (current.equals(previous)) throw new Error("FIELD_ENCRYPTION_KEY and FIELD_ENCRYPTION_KEY_PREVIOUS are the same key.");

const r = await rotateFieldKey({ adminUrl: requireEnv("DATABASE_URL_ADMIN"), currentKey: current, previousKey: previous, dryRun });
console.log(`${dryRun ? "Dry run (nothing saved): " : ""}${r.scanned} encrypted values in ${r.columns.length} columns; ${r.rotated} ${dryRun ? "would be" : ""} re-encrypted, ${r.alreadyCurrent} already on the current key.`);
if (!dryRun) console.log("Next: remove FIELD_ENCRYPTION_KEY_PREVIOUS from hosting and redeploy.");
