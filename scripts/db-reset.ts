// Development only: drops the local database and recreates it (migrations + synthetic seed).
import { execSync } from "node:child_process";
import postgres from "postgres";
import { LOCAL_DEFAULTS, loadEnv } from "./lib/env";

loadEnv();
if (process.env.APP_ENV !== "development") {
  console.error("db:reset only runs when APP_ENV=development.");
  process.exit(1);
}
const root = postgres(`postgres://${LOCAL_DEFAULTS.adminUser}:${LOCAL_DEFAULTS.adminPassword}@127.0.0.1:${LOCAL_DEFAULTS.port}/postgres`, { max: 1, onnotice: () => {} });
await root.unsafe(`drop database if exists ${LOCAL_DEFAULTS.database} with (force)`);
await root.unsafe(`create database ${LOCAL_DEFAULTS.database} encoding 'UTF8' template template0 lc_collate 'C' lc_ctype 'C'`);
await root.end();
execSync("npm run db:migrate", { stdio: "inherit" });
execSync("npm run db:seed", { stdio: "inherit" });
