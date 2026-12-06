// Hands a seeded demo leader account (e.g. the President) on the hosted demonstration to a real person:
// changes its email and display name, gives it a FRESH authenticator secret and recovery codes in the
// same transaction (so nobody else can set up an authenticator first on the public demo), signs out
// its sessions, and asks the person to accept the confidentiality agreement themselves.
//
//   npm run hosted:set-leader -- --owner-env <file> --from priya@demo.sprout2stem.test --to <email> --name "Sprout2STEM President"
//
// <file> comes from `vercel env pull <file> --environment development`. Secrets stay on this computer:
// the QR code goes to .local/authenticator-<email>.png and the secret and recovery codes to
// .local/hosted-admin-accounts.txt (both git-ignored). Nothing secret is printed.
import { randomBytes } from "node:crypto";
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import postgres from "postgres";
import QRCode from "qrcode";
import { encryptWithKey, fieldKeyFromBase64, hmac } from "../src/lib/crypto";
import { generateTotpSecret, otpauthUri } from "../src/lib/auth/totp";

const arg = (name: string) => { const i = process.argv.indexOf(name); return i > -1 ? process.argv[i + 1] : undefined; };
const ownerEnv = arg("--owner-env");
const from = arg("--from")?.trim().toLowerCase();
const to = arg("--to")?.trim().toLowerCase();
const name = arg("--name")?.trim();
if (!ownerEnv || !from || !to || !name) throw new Error('Usage: npm run hosted:set-leader -- --owner-env <file> --from <current email> --to <new email> --name "<display name>"');
if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) throw new Error("--to must be an email address.");

const readEnv = (file: string) => Object.fromEntries(readFileSync(file, "utf8").split(/\r?\n/)
  .map((l) => l.match(/^([A-Z0-9_]+)=(.*)$/)).filter((m): m is RegExpMatchArray => !!m).map((m) => [m[1]!, m[2]!.replace(/^"(.*)"$/, "$1")]));
const ownerUrl = readEnv(ownerEnv).DATABASE_URL_UNPOOLED;
const secrets = readEnv(path.join(".local", "hosted-secrets.env"));
if (!ownerUrl || !secrets.FIELD_ENCRYPTION_KEY || !secrets.SESSION_PEPPER) throw new Error("Missing the owner connection or .local/hosted-secrets.env.");
const fieldKey = fieldKeyFromBase64(secrets.FIELD_ENCRYPTION_KEY);

const totpSecret = generateTotpSecret();
const recovery = Array.from({ length: 8 }, () => randomBytes(6).toString("base64url").replace(/[^A-Za-z0-9]/g, "").slice(0, 8).toUpperCase().padEnd(8, "X"));
const hashed = recovery.map((c) => hmac(secrets.SESSION_PEPPER!, `recovery:${c}`));

const sql = postgres(ownerUrl, { max: 1, onnotice: () => {} });
const roles = await sql.begin(async (tx) => {
  const [user] = await tx<{ id: string }[]>`select id from hub_auth.users where email = ${from}`;
  if (!user) throw new Error(`No account with the email ${from}.`);
  const taken = await tx`select 1 from hub_auth.users where email = ${to}`;
  if (taken.length) throw new Error(`${to} already has an account.`);
  const [member] = await tx<{ id: string; chapter_id: string }[]>`select id, chapter_id from hub.staff_members where user_id = ${user.id}`;
  if (!member) throw new Error(`${from} is not a staff member.`);
  await tx`update hub_auth.users set email = ${to} where id = ${user.id}`;
  await tx`update hub.staff_members set email = ${to}, display_name = ${name}, status = 'active', confidentiality_ack_at = null where id = ${member.id}`;
  await tx`insert into hub_auth.totp_factors (user_id, secret_enc, confirmed_at, last_used_step, recovery_codes)
           values (${user.id}, ${encryptWithKey(fieldKey, totpSecret)}, now(), null, ${tx.json(hashed)})
           on conflict (user_id) do update set secret_enc = excluded.secret_enc, confirmed_at = now(), last_used_step = null, recovery_codes = excluded.recovery_codes`;
  await tx`update hub_auth.sessions set revoked_at = now() where user_id = ${user.id} and revoked_at is null`;
  await tx`insert into hub.audit_events (chapter_id, actor_kind, action, target_type, target_id, metadata)
           values (${member.chapter_id}, 'system', 'staff.leader_handed_over', 'staff_member', ${member.id}, '{}'::jsonb)`;
  return (await tx<{ role: string }[]>`select role from hub.role_assignments where staff_member_id = ${member.id} and revoked_at is null`).map((r) => r.role);
});
await sql.end();

const safe = to.replace(/[^a-z0-9]+/g, "-");
const qrFile = path.join(".local", `authenticator-${safe}.png`);
await QRCode.toFile(qrFile, otpauthUri(totpSecret, to), { margin: 2, width: 360 });
const accounts = path.join(".local", "hosted-admin-accounts.txt");
if (!existsSync(accounts)) writeFileSync(accounts, "# Hosted demonstration leader accounts. Keep private; copy to the password manager.\n");
appendFileSync(accounts, [
  "", `${to}  roles: ${roles.join(", ")}  (was ${from}, set ${new Date().toISOString().slice(0, 10)})`,
  `  TOTP secret: ${totpSecret}`, `  Authenticator QR code: ${qrFile}`,
  `  Recovery codes (each works once): ${recovery.join(" ")}`,
].join("\n") + "\n");
// Keep `npm run hosted:totp` working with the new email.
const demoFile = path.join(".local", "hosted-demo-accounts.txt");
if (existsSync(demoFile)) {
  writeFileSync(demoFile, readFileSync(demoFile, "utf8").split(/\r?\n/).map((l) =>
    l.startsWith(from) ? `${to.padEnd(40)} ${roles.join(", ").padEnd(28)} TOTP secret: ${totpSecret}` : l).join("\n"));
}
console.log(`${from} is now ${to} (${roles.join(", ")}). Fresh authenticator set; QR code in ${qrFile}; secret and recovery codes in ${accounts}.`);
