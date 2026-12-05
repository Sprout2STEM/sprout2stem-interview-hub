import "server-only";
import { authSql } from "@/lib/db/context";

/**
 * Database-backed fixed-window rate limiter (works on serverless hosting with no extra service).
 * Returns true when the request is allowed.
 */
export async function allow(bucket: string, limit: number, windowSeconds: number): Promise<boolean> {
  const sql = authSql();
  const rows = await sql<{ count: number }[]>`
    insert into hub_auth.rate_limits (bucket, window_start, count)
    values (${bucket}, to_timestamp(floor(extract(epoch from now()) / ${windowSeconds}) * ${windowSeconds}), 1)
    on conflict (bucket, window_start) do update set count = hub_auth.rate_limits.count + 1
    returning count`;
  return (rows[0]?.count ?? 0) <= limit;
}

export async function pruneRateLimits(): Promise<void> {
  await authSql()`delete from hub_auth.rate_limits where window_start < now() - interval '2 days'`;
}
