import "server-only";
import postgres from "postgres";
import { config } from "@/lib/config";

export type PoolName = "auth" | "applicant" | "staff" | "jobs";

const URL_KEYS: Record<PoolName, "DATABASE_URL_AUTH" | "DATABASE_URL_APPLICANT" | "DATABASE_URL_STAFF" | "DATABASE_URL_JOBS"> = {
  auth: "DATABASE_URL_AUTH",
  applicant: "DATABASE_URL_APPLICANT",
  staff: "DATABASE_URL_STAFF",
  jobs: "DATABASE_URL_JOBS",
};

const g = globalThis as unknown as { __hubPools?: Map<PoolName, postgres.Sql> };

/**
 * One connection pool per runtime database role. None of these roles can bypass row-level
 * security; the applicant pool has no privileges on evaluation tables at all.
 */
export function pool(name: PoolName): postgres.Sql {
  g.__hubPools ??= new Map();
  let sql = g.__hubPools.get(name);
  if (!sql) {
    const c = config();
    const url = c[URL_KEYS[name]];
    sql = postgres(url, {
      max: c.APP_ENV === "production" ? 3 : 6,
      idle_timeout: 20,
      connect_timeout: 10,
      prepare: !c.DATABASE_POOLER_MODE,
      onnotice: () => {},
      ssl: /sslmode=require/.test(url) ? "require" : undefined,
    });
    g.__hubPools.set(name, sql);
  }
  return sql;
}
