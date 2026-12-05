// One command for local development: starts PostgreSQL, applies migrations, seeds synthetic data on
// first run, starts Next.js, and runs the job tick every minute (email queue, reminders, releases).
import { spawn } from "node:child_process";
import { existsSync, writeFileSync, copyFileSync } from "node:fs";
import path from "node:path";
import postgres from "postgres";
import { LOCAL_DEFAULTS, loadEnv } from "./lib/env";
import { startLocalPostgres } from "./lib/local-pg";
import { runMigrations, setRolePasswords } from "./lib/migrate-lib";

if (!existsSync(".env.local")) {
  copyFileSync(".env.example", ".env.local");
  console.log("Created .env.local from .env.example (development defaults).");
}
loadEnv();

const pg = await startLocalPostgres({ dataDir: path.resolve(".local", "pgdata"), port: LOCAL_DEFAULTS.port, database: LOCAL_DEFAULTS.database });
await runMigrations(pg.adminUrl, (m) => console.log(`[db] ${m}`));
await setRolePasswords(pg.adminUrl, LOCAL_DEFAULTS.rolePasswords);

const admin = postgres(pg.adminUrl, { max: 1, onnotice: () => {} });
const [{ n }] = await admin<[{ n: number }]>`select count(*)::int as n from hub.chapters`;
await admin.end();
if (n === 0) {
  console.log("[db] Empty database — seeding synthetic demo data…");
  await run("npx", ["tsx", "--conditions=react-server", "scripts/seed.ts"]);
}

writeFileSync(path.resolve(".local", "dev.pid"), String(process.pid));
const next = spawn("npx", ["next", "dev"], { stdio: "inherit", shell: true });
const tick = setInterval(() => {
  void run("npx", ["tsx", "--conditions=react-server", "scripts/jobs-tick.ts", "--quiet"]).catch(() => {});
}, 60_000);

const shutdown = async () => {
  clearInterval(tick);
  next.kill();
  await pg.stop();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
next.on("exit", () => void shutdown());

function run(cmd: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: "inherit", shell: true });
    p.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} ${args.join(" ")} exited ${code}`))));
  });
}
