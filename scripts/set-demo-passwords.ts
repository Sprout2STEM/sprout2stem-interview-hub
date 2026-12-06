// Gives every invented @demo.sprout2stem.test account that has no password the public demo password,
// and optionally sets the team addresses that receive interview requests.
//
//   npm run demo:passwords                                   (local database, DATABASE_URL_ADMIN)
//   npm run demo:passwords -- --owner-env <file>             (hosted demo; file from `vercel env pull`)
//   ... --notify "team@example.org,president@example.org"
//
// Real email addresses are never given a password here; their owners set one with "Forgot your password?".
import { readFileSync } from "node:fs";
import postgres from "postgres";
import { hashPassword } from "../src/lib/auth/password";
import { DEMO_ACCOUNT_PASSWORD } from "../src/lib/constants";
import { loadEnv, requireEnv } from "./lib/env";

loadEnv();
const arg = (name: string) => { const i = process.argv.indexOf(name); return i > -1 ? process.argv[i + 1] : undefined; };
const ownerEnv = arg("--owner-env");
const url = ownerEnv
  ? readFileSync(ownerEnv, "utf8").match(/^DATABASE_URL_UNPOOLED="?([^"\r\n]+)"?/m)?.[1]
  : requireEnv("DATABASE_URL_ADMIN");
if (!url) throw new Error("No database URL found.");
const notify = arg("--notify")?.split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter(Boolean);

const sql = postgres(url, { max: 1, onnotice: () => {} });
const hash = await hashPassword(DEMO_ACCOUNT_PASSWORD);
const updated = await sql`update hub_auth.users set password_hash = ${hash}, password_changed_at = now(), email_verified_at = coalesce(email_verified_at, now())
                          where email like '%@demo.sprout2stem.test' and password_hash is null returning id`;
console.log(`${updated.length} demo accounts now use the demo password.`);
if (notify) {
  if (notify.some((e) => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e))) throw new Error("--notify has an invalid address.");
  for (const { id } of await sql<{ id: string }[]>`select id from hub.chapters`) {
    await sql`insert into hub.platform_settings (chapter_id, key, value) values (${id}, 'notification_emails', ${sql.json(notify)})
              on conflict (chapter_id, key) do update set value = excluded.value, updated_at = now()`;
  }
  console.log(`Interview requests will be emailed to ${notify.length} address(es).`);
}
await sql.end();
