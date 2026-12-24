// End-to-end test server. Starts a disposable PostgreSQL with SYNTHETIC seed data, builds the Hub
// into its own folder (.next-e2e) and serves the production build on E2E_PORT (default 3100).
// Playwright starts and stops this script; nothing here touches the development database.
import { spawn, spawnSync } from "node:child_process";
import { rmSync } from "node:fs";
import path from "node:path";
import { startLocalPostgres } from "./lib/local-pg";
import { runMigrations, setRolePasswords } from "./lib/migrate-lib";

const PORT = Number(process.env.E2E_PORT ?? 3100);
const DB_PORT = Number(process.env.E2E_DB_PORT ?? 54339);
const ROOT = process.cwd();
// Each database port gets its own folder, so parts of the suite can run side by side
// (E2E_PORT and E2E_DB_PORT, with E2E_SKIP_BUILD=1 to share one build).
const SUFFIX = DB_PORT === 54339 ? "" : `-${DB_PORT}`;
const DATA_DIR = path.resolve(ROOT, ".local", `e2e-pg${SUFFIX}`);
const PASSWORDS: Record<string, string> = {
  hub_auth_rt: "e2e_auth_pw",
  hub_applicant_rt: "e2e_applicant_pw",
  hub_staff_rt: "e2e_staff_pw",
  hub_jobs_rt: "e2e_jobs_pw",
  hub_backup_ro: "e2e_backup_pw",
};

// A previous run may have been force-stopped; always start from an empty database.
rmSync(DATA_DIR, { recursive: true, force: true });
const pg = await startLocalPostgres({ dataDir: DATA_DIR, port: DB_PORT, database: "hub", persistent: false });
await runMigrations(pg.adminUrl);
await setRolePasswords(pg.adminUrl, PASSWORDS);

const url = (role: string) => `postgres://${role}:${PASSWORDS[role]}@127.0.0.1:${DB_PORT}/hub`;
// Throwaway values for a throwaway database. APP_ENV=development keeps sign-in codes on screen
// (EMAIL_PROVIDER=manual); never use these settings for a real deployment.
const env: NodeJS.ProcessEnv = {
  ...process.env,
  // E2E_APP_ENV=production runs the suite exactly like the hosted demonstration (secure cookies,
  // production checks, on-screen codes only because the data is synthetic).
  APP_ENV: process.env.E2E_APP_ENV === "production" ? "production" : "development",
  DEMO_SHOW_SIGNIN_CODES: "true",
  APP_BASE_URL: `http://localhost:${PORT}`,
  DEFAULT_CHAPTER_SLUG: "sprout2stem",
  DATABASE_URL_AUTH: url("hub_auth_rt"),
  DATABASE_URL_APPLICANT: url("hub_applicant_rt"),
  DATABASE_URL_STAFF: url("hub_staff_rt"),
  DATABASE_URL_JOBS: url("hub_jobs_rt"),
  DATABASE_URL_BACKUP: url("hub_backup_ro"),
  DATABASE_URL_ADMIN: pg.adminUrl,
  SESSION_PEPPER: "e2e-session-pepper-not-a-secret-0001",
  TOMBSTONE_PEPPER: "e2e-tombstone-pepper-not-a-secret-01",
  FIELD_ENCRYPTION_KEY: Buffer.alloc(32, 11).toString("base64"),
  JOBS_TICK_SECRET: "e2e-jobs-tick-secret-0001",
  EMAIL_PROVIDER: "manual",
  ADMIN_EMAIL: "admin@demo.sprout2stem.test",
  DEV_SHOW_SIGNIN_CODES: "true",
  VIDEO_PROVIDER: "meet",
  SEED_ACCOUNTS_FILE: path.join(".local", `e2e-accounts${SUFFIX}.txt`),
  NEXT_DIST_DIR: ".next-e2e",
  NEXT_TELEMETRY_DISABLED: "1",
};

const tsx = path.join(ROOT, "node_modules", "tsx", "dist", "cli.mjs");
const next = path.join(ROOT, "node_modules", "next", "dist", "bin", "next");

// The seed refuses APP_ENV=production on purpose; this database is throwaway and synthetic.
const seeded = spawnSync(process.execPath, [tsx, "--conditions=react-server", "scripts/seed.ts"], { env: { ...env, APP_ENV: "development" }, stdio: ["ignore", "ignore", "inherit"] });
if (seeded.status !== 0) {
  await pg.stop();
  throw new Error("Seeding the end-to-end database failed.");
}

if (process.env.E2E_SKIP_BUILD !== "1") {
  const built = spawnSync(process.execPath, [next, "build"], { env, stdio: "inherit" });
  if (built.status !== 0) {
    await pg.stop();
    throw new Error("next build failed for the end-to-end run.");
  }
}

const server = spawn(process.execPath, [next, "start", "--port", String(PORT)], { env, stdio: "inherit" });
let stopping = false;
const shutdown = async () => {
  if (stopping) return;
  stopping = true;
  server.kill();
  await pg.stop().catch(() => {});
  rmSync(DATA_DIR, { recursive: true, force: true });
  process.exit(0);
};
server.on("exit", () => void shutdown());
process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
