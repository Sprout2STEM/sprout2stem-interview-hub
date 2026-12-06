// One-time setup of the hosted PUBLIC DEMONSTRATION (synthetic data only) on Vercel + Neon.
//
//   npm run hosted:setup -- --owner-env <file> [--base-url https://…] [--skip-vercel]
//
// <file> is the output of `vercel env pull <file> --environment development` after the Neon database
// was connected to the project's *development* environment only, so the owner connection never sits
// in the live site's settings. The script:
//   1. applies the migrations with the owner connection,
//   2. gives each runtime role a random password,
//   3. creates (or reuses) the app secrets, kept in .local/hosted-secrets.env (git-ignored; copy them
//      to the password manager),
//   4. seeds the invented demo data once (accounts in .local/hosted-demo-accounts.txt),
//   5. stores the runtime settings as Production environment variables on Vercel, reading every value
//      from standard input so nothing secret appears on screen or in shell history.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import postgres from "postgres";
import { runMigrations, setRolePasswords } from "./lib/migrate-lib";

const arg = (name: string) => { const i = process.argv.indexOf(name); return i > -1 ? process.argv[i + 1] : undefined; };
const ownerEnvFile = arg("--owner-env");
if (!ownerEnvFile) throw new Error("Usage: npm run hosted:setup -- --owner-env <file from vercel env pull> [--base-url https://…] [--skip-vercel]");
const baseUrl = arg("--base-url") ?? "https://sprout2stem-interview-hub.vercel.app";
const skipVercel = process.argv.includes("--skip-vercel");

const pulled = Object.fromEntries(readFileSync(ownerEnvFile, "utf8").split(/\r?\n/)
  .map((l) => l.match(/^([A-Z0-9_]+)=(.*)$/)).filter((m): m is RegExpMatchArray => !!m)
  .map((m) => [m[1]!, m[2]!.replace(/^"(.*)"$/, "$1")]));
const ownerUrl = pulled.DATABASE_URL_UNPOOLED || pulled.POSTGRES_URL_NON_POOLING || pulled.DATABASE_URL;
if (!ownerUrl) throw new Error(`${ownerEnvFile} has no DATABASE_URL_UNPOOLED, POSTGRES_URL_NON_POOLING or DATABASE_URL.`);

const secretsFile = path.join(".local", "hosted-secrets.env");
mkdirSync(".local", { recursive: true });
const saved: Record<string, string> = existsSync(secretsFile)
  ? Object.fromEntries(readFileSync(secretsFile, "utf8").split(/\r?\n/).map((l) => l.match(/^([A-Z0-9_]+)=(.*)$/)).filter((m): m is RegExpMatchArray => !!m).map((m) => [m[1]!, m[2]!]))
  : {};
const secret = (name: string, bytes = 32) => (saved[name] ??= randomBytes(bytes).toString("base64"));
const roles = { DATABASE_URL_AUTH: "hub_auth_rt", DATABASE_URL_APPLICANT: "hub_applicant_rt", DATABASE_URL_STAFF: "hub_staff_rt", DATABASE_URL_JOBS: "hub_jobs_rt" } as const;
const passwords: Record<string, string> = {};
for (const role of [...Object.values(roles), "hub_backup_ro"]) passwords[role] = secret(`ROLE_PASSWORD_${role.toUpperCase()}`, 24).replace(/[+/=]/g, "x");

console.log("1/5 Applying migrations…");
const m = await runMigrations(ownerUrl);
console.log(`    ${m.applied.length} applied, ${m.skipped.length} already applied.`);
console.log("2/5 Setting runtime role passwords…");
await setRolePasswords(ownerUrl, passwords);

const owner = new URL(ownerUrl);
const roleUrl = (role: string) => {
  const u = new URL(ownerUrl);
  u.username = role;
  u.password = passwords[role]!;
  if (!u.searchParams.get("sslmode")) u.searchParams.set("sslmode", "require");
  return u.toString();
};
const env: Record<string, string> = {
  APP_ENV: "production",
  APP_BASE_URL: baseUrl,
  DEFAULT_CHAPTER_SLUG: "sprout2stem",
  DATABASE_POOLER_MODE: "false",
  SESSION_PEPPER: secret("SESSION_PEPPER"),
  FIELD_ENCRYPTION_KEY: secret("FIELD_ENCRYPTION_KEY"),
  TOMBSTONE_PEPPER: secret("TOMBSTONE_PEPPER"),
  JOBS_TICK_SECRET: secret("JOBS_TICK_SECRET").replace(/[+/=]/g, "x"),
  EMAIL_PROVIDER: "manual",
  DEMO_SHOW_SIGNIN_CODES: "true",
  VIDEO_PROVIDER: "meet",
};
for (const [key, role] of Object.entries(roles)) env[key] = roleUrl(role);

console.log("3/5 Saving secrets to .local/hosted-secrets.env (git-ignored)…");
writeFileSync(secretsFile, [
  "# Hosted demonstration secrets. Copy to the password manager. Never commit or share this file.",
  ...Object.entries(saved).map(([k, v]) => `${k}=${v}`),
  `DATABASE_URL_BACKUP=${roleUrl("hub_backup_ro")}`,
  `DATABASE_HOST=${owner.host}`,
].join("\n") + "\n");

console.log("4/5 Seeding invented demo data (first run only)…");
const sql = postgres(ownerUrl, { max: 1, onnotice: () => {} });
const [{ n }] = await sql<[{ n: number }]>`select count(*)::int as n from hub.chapters`;
await sql.end();
if (n === 0) {
  const tsx = path.join("node_modules", "tsx", "dist", "cli.mjs");
  const r = spawnSync(process.execPath, [tsx, "--conditions=react-server", "scripts/seed.ts"], {
    env: { ...process.env, ...env, APP_ENV: "development", DATABASE_URL_ADMIN: ownerUrl, SEED_ACCOUNTS_FILE: path.join(".local", "hosted-demo-accounts.txt") },
    stdio: ["ignore", "ignore", "inherit"],
  });
  if (r.status !== 0) throw new Error("Seeding failed.");
  console.log("    Demo accounts: .local/hosted-demo-accounts.txt");
} else {
  console.log("    Already seeded; left as it is.");
}

if (skipVercel) {
  console.log("5/5 Skipped (--skip-vercel).");
} else {
  console.log("5/5 Storing Production environment variables on Vercel…");
  const sensitive = new Set(["SESSION_PEPPER", "FIELD_ENCRYPTION_KEY", "TOMBSTONE_PEPPER", "JOBS_TICK_SECRET", ...Object.keys(roles)]);
  for (const [key, value] of Object.entries(env)) {
    const r = spawnSync("vercel", ["env", "add", key, "--environment", "production", "--force", sensitive.has(key) ? "--sensitive" : "--no-sensitive"], {
      input: value, shell: process.platform === "win32", stdio: ["pipe", "ignore", "pipe"], encoding: "utf8",
    });
    if (r.status !== 0) throw new Error(`vercel env add ${key} failed: ${(r.stderr ?? "").trim().slice(-300)}`);
    console.log(`    ${key} ✓`);
  }
}
console.log("Done. Next: vercel deploy --prod");
