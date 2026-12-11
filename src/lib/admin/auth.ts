import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { config } from "@/lib/config";
import { hashSessionToken, randomToken } from "@/lib/crypto";
import { authSql } from "@/lib/db/context";

/** The admin's browser stays signed in this long (owner's request: a password the site remembers). */
export const ADMIN_SESSION_SECONDS = 30 * 24 * 60 * 60;

const cookieName = () => (config().APP_ENV === "production" ? "__Host-hub_admin" : "hub_admin");

/** Where /admin setup and reset codes go: ADMIN_EMAIL, else the Gmail the site sends from. Never a typed address. */
export function adminEmail(): string | null {
  const c = config();
  return (c.ADMIN_EMAIL ?? c.SMTP_USER ?? "").trim().toLowerCase() || null;
}

export async function hasAdminPassword(): Promise<boolean> {
  const rows = await authSql()`select 1 from hub_auth.admin_password where id`;
  return rows.length > 0;
}

/** Saves a new admin password and signs out every admin browser. */
export async function setAdminPassword(password: string): Promise<void> {
  const hash = await hashPassword(password);
  const sql = authSql();
  await sql`insert into hub_auth.admin_password (id, password_hash, changed_at) values (true, ${hash}, now())
            on conflict (id) do update set password_hash = excluded.password_hash, changed_at = now()`;
  await sql`update hub_auth.admin_sessions set revoked_at = now() where revoked_at is null`;
}

export async function checkAdminPassword(password: string): Promise<boolean> {
  const [row] = await authSql()<{ password_hash: string }[]>`select password_hash from hub_auth.admin_password where id`;
  // verifyPassword still does the work when no password exists, so timing stays the same.
  return (await verifyPassword(row?.password_hash ?? null, password)) && !!row;
}

export async function startAdminSession(): Promise<void> {
  const token = randomToken(32);
  await authSql()`insert into hub_auth.admin_sessions (token_hash, expires_at)
                  values (${hashSessionToken(token)}, now() + make_interval(secs => ${ADMIN_SESSION_SECONDS}))`;
  (await cookies()).set(cookieName(), token, {
    httpOnly: true,
    secure: config().APP_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: ADMIN_SESSION_SECONDS,
  });
}

/** The live admin session's token hash (what the database's admin functions check), or null. */
export async function adminSessionHash(): Promise<string | null> {
  const token = (await cookies()).get(cookieName())?.value;
  if (!token || token.length > 100) return null;
  const hash = hashSessionToken(token);
  const rows = await authSql()`select 1 from hub_auth.admin_sessions where token_hash = ${hash} and revoked_at is null and expires_at > now()`;
  return rows.length ? hash : null;
}

/** For admin-only pages and actions: the session hash, or back to the /admin sign-in. */
export async function requireAdmin(): Promise<string> {
  const hash = await adminSessionHash();
  if (!hash) redirect("/admin");
  return hash;
}

export async function endAdminSession(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(cookieName())?.value;
  if (token) await authSql()`update hub_auth.admin_sessions set revoked_at = now() where token_hash = ${hashSessionToken(token)}`;
  jar.delete(cookieName());
}
