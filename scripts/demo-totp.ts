// Prints the current authenticator code for a leader account on the hosted demonstration, from the
// secrets in .local/hosted-demo-accounts.txt (git-ignored; written by the seed and hosted:set-leader).
//   npm run hosted:totp -- priya@demo.sprout2stem.test
import { readFileSync } from "node:fs";
import path from "node:path";
import { currentStep, totpAt } from "../src/lib/auth/totp";

const email = (process.argv[2] ?? "").toLowerCase();
const file = process.argv[3] ?? path.join(".local", "hosted-demo-accounts.txt");
if (!email.includes("@")) {
  console.error("Usage: npm run hosted:totp -- <leader email> (accounts listed in .local/hosted-demo-accounts.txt)");
  process.exit(1);
}
const line = readFileSync(file, "utf8").split(/\r?\n/).find((l) => l.startsWith(email));
const secret = line?.match(/TOTP secret: ([A-Z2-7]+)/)?.[1];
if (!secret) {
  console.error(`No authenticator secret for ${email} in ${file}. Only leader accounts have one.`);
  process.exit(1);
}
console.log(`Current code: ${totpAt(secret, currentStep())} (valid for ${30 - (Math.floor(Date.now() / 1000) % 30)}s)`);
