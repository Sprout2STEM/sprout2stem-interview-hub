// Generates the organization's backup key pair (age X25519). Run this OFFLINE with both key holders.
// The public key goes into the backup configuration; the private key must be stored in the shared
// vault and on paper with the adult adviser. Never in the repository, the app or the database.
//
//   npm run backup:keygen                      prints both keys once (nothing written to disk)
//   npm run backup:keygen -- --out <file>      writes the private key to <file> (owner-only) and
//                                              prints only the public key, so the private key never
//                                              appears on screen or in a terminal log
import { existsSync, writeFileSync } from "node:fs";
import { generateX25519Identity, identityToRecipient } from "age-encryption";

const i = process.argv.indexOf("--out");
const out = i > -1 ? process.argv[i + 1] : undefined;
if (i > -1 && !out) throw new Error("--out needs a file path.");
if (out && existsSync(out)) throw new Error(`${out} already exists; refusing to overwrite a private key.`);

const identity = await generateX25519Identity();
const recipient = await identityToRecipient(identity);
if (out) {
  writeFileSync(out, `${identity}\n`, { mode: 0o600, flag: "wx" });
  console.log(`PRIVATE key written to ${out}. Copy it into the password manager (and a paper copy for the adviser), then delete the file.`);
  console.log("PUBLIC key (safe to store in BACKUP_AGE_RECIPIENTS):");
  console.log(recipient);
} else {
  console.log("PUBLIC key (safe to store in BACKUP_AGE_RECIPIENTS):");
  console.log(recipient);
  console.log("\nPRIVATE key — store in the vault and print a copy for the adviser's sealed envelope. Do NOT save it in the repository, the app or the database:");
  console.log(identity);
}
