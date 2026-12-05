import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import postgres from "postgres";

const MIGRATIONS_DIR = path.resolve(import.meta.dirname, "..", "..", "db", "migrations");

export interface MigrationResult {
  applied: string[];
  skipped: string[];
}

/** Applies db/migrations/*.sql in order, each in its own transaction, recording them in hub_meta. */
export async function runMigrations(adminUrl: string, log: (msg: string) => void = () => {}): Promise<MigrationResult> {
  const sql = postgres(adminUrl, { max: 1, onnotice: () => {} });
  const result: MigrationResult = { applied: [], skipped: [] };
  try {
    await sql.unsafe(`
      create schema if not exists hub_meta;
      revoke all on schema hub_meta from public;
      create table if not exists hub_meta.schema_migrations (
        name text primary key,
        applied_at timestamptz not null default now()
      );
    `);
    const done = new Set((await sql<{ name: string }[]>`select name from hub_meta.schema_migrations`).map((r) => r.name));
    const files = readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith(".sql")).sort();
    for (const file of files) {
      if (done.has(file)) {
        result.skipped.push(file);
        continue;
      }
      const body = readFileSync(path.join(MIGRATIONS_DIR, file), "utf8");
      await sql.begin(async (tx) => {
        await tx.unsafe(body);
        await tx`insert into hub_meta.schema_migrations (name) values (${file})`;
      });
      result.applied.push(file);
      log(`applied ${file}`);
    }
  } finally {
    await sql.end();
  }
  return result;
}

/** Sets LOGIN passwords for the runtime roles. Local/test use, or run once by the owner in production. */
export async function setRolePasswords(adminUrl: string, passwords: Record<string, string>): Promise<void> {
  const sql = postgres(adminUrl, { max: 1, onnotice: () => {} });
  try {
    for (const [role, password] of Object.entries(passwords)) {
      if (!/^hub_[a-z_]+$/.test(role)) throw new Error(`Unexpected role name ${role}`);
      await sql.unsafe(`alter role ${role} with login password ${quoteLiteral(password)}`);
    }
  } finally {
    await sql.end();
  }
}

function quoteLiteral(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

export async function latestMigration(url: string): Promise<string | null> {
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    const rows = await sql<{ name: string }[]>`select name from hub_meta.schema_migrations order by name desc limit 1`;
    return rows[0]?.name ?? null;
  } finally {
    await sql.end();
  }
}
