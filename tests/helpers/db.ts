import postgres from "postgres";
import { inject } from "vitest";
import { TEST_ROLE_PASSWORDS } from "../setup/constants";

export type RuntimeRole = "hub_applicant_rt" | "hub_staff_rt" | "hub_jobs_rt" | "hub_auth_rt";
export type Sql = postgres.Sql;
export type Tx = postgres.TransactionSql;

const clients = new Map<string, Sql>();

export function admin(): Sql {
  return client("admin", inject("adminUrl"));
}

export function roleClient(role: RuntimeRole): Sql {
  const url = `postgres://${role}:${TEST_ROLE_PASSWORDS[role]}@127.0.0.1:${inject("dbPort")}/hub`;
  return client(role, url);
}

function client(key: string, url: string): Sql {
  let c = clients.get(key);
  if (!c) {
    c = postgres(url, { max: 2, onnotice: () => {}, prepare: false });
    clients.set(key, c);
  }
  return c;
}

export async function closeAll(): Promise<void> {
  await Promise.all([...clients.values()].map((c) => c.end()));
  clients.clear();
}

export interface Ctx {
  userId?: string | null;
  chapterId?: string | null;
  actorKind?: "applicant" | "staff" | "system";
}

/** Runs fn inside a transaction as the given runtime role with the request context set (like the app does). */
export async function as<T>(role: RuntimeRole, ctx: Ctx, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const sql = roleClient(role);
  return (await sql.begin(async (tx) => {
    await tx`select set_config('app.user_id', ${ctx.userId ?? ""}, true),
                    set_config('app.chapter_id', ${ctx.chapterId ?? ""}, true),
                    set_config('app.actor_kind', ${ctx.actorKind ?? (role === "hub_applicant_rt" ? "applicant" : role === "hub_jobs_rt" ? "system" : "staff")}, true)`;
    return fn(tx);
  })) as T;
}

/** Returns the Postgres error message (or null when the call succeeds). */
export async function errorOf(p: Promise<unknown>): Promise<string | null> {
  try {
    await p;
    return null;
  } catch (e) {
    return (e as Error).message;
  }
}
