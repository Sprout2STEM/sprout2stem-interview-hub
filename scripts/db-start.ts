// Starts the local development PostgreSQL (embedded, no Docker or account needed) and keeps it running.
import path from "node:path";
import { LOCAL_DEFAULTS, loadEnv } from "./lib/env";
import { startLocalPostgres } from "./lib/local-pg";

loadEnv();
const dataDir = path.resolve(".local", "pgdata");
const pg = await startLocalPostgres({ dataDir, port: LOCAL_DEFAULTS.port, database: LOCAL_DEFAULTS.database });
console.log(`PostgreSQL 17 running on 127.0.0.1:${LOCAL_DEFAULTS.port} (data: ${dataDir}). Press Ctrl+C to stop.`);
const shutdown = async () => {
  await pg.stop();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
setInterval(() => {}, 1 << 30);
