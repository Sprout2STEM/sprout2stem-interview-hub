// Generates the organization's backup key pair (age X25519). Run this OFFLINE with both key holders.
// The public key goes into the backup configuration; the private key is printed ONCE and must be
// stored in the shared vault and on paper with the adult adviser. It is never written to disk here.
import { generateX25519Identity, identityToRecipient } from "age-encryption";

const identity = await generateX25519Identity();
const recipient = await identityToRecipient(identity);
console.log("PUBLIC key (safe to store in BACKUP_AGE_RECIPIENTS):");
console.log(recipient);
console.log("\nPRIVATE key — store in the vault and print a copy for the adviser's sealed envelope. Do NOT save it in the repository, the app or the database:");
console.log(identity);
