import EmbeddedPostgres from "embedded-postgres";
import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import postgres from "postgres";

export interface LocalPgOptions {
  dataDir: string;
  port: number;
  database: string;
  user?: string;
  password?: string;
  persistent?: boolean;
}

/**
 * Starts a real PostgreSQL 17 server from the `embedded-postgres` package (no Docker, no account).
 * Used for local development and the automated test suite.
 */
export async function startLocalPostgres(opts: LocalPgOptions): Promise<{ stop: () => Promise<void>; adminUrl: string }> {
  const user = opts.user ?? "postgres";
  const password = opts.password ?? "postgres";
  mkdirSync(path.dirname(opts.dataDir), { recursive: true });
  const pg = new EmbeddedPostgres({
    databaseDir: opts.dataDir,
    user,
    password,
    port: opts.port,
    persistent: opts.persistent ?? true,
    initdbFlags: ["--encoding=UTF8", "--locale=C", "--auth=scram-sha-256"],
    onLog: () => {},
    onError: (message: unknown) => {
      const text = String(message ?? "");
      if (text.trim()) process.stderr.write(`[postgres] ${text}\n`);
    },
  });
  if (!existsSync(path.join(opts.dataDir, "PG_VERSION"))) {
    await pg.initialise();
  }
  await pg.start();

  const rootUrl = `postgres://${user}:${password}@127.0.0.1:${opts.port}/postgres`;
  const root = postgres(rootUrl, { max: 1, onnotice: () => {} });
  const exists = await root`select 1 from pg_database where datname = ${opts.database}`;
  if (exists.length === 0) {
    if (!/^[a-z_][a-z0-9_]*$/.test(opts.database)) throw new Error("Invalid database name");
    await root.unsafe(`create database ${opts.database} encoding 'UTF8' template template0 lc_collate 'C' lc_ctype 'C'`);
  }
  await root.end();

  return {
    adminUrl: `postgres://${user}:${password}@127.0.0.1:${opts.port}/${opts.database}`,
    stop: async () => {
      await pg.stop();
    },
  };
}
