import "server-only";
import { cookies } from "next/headers";
import { config } from "@/lib/config";
import { hashSessionToken, randomToken } from "@/lib/crypto";
import { authSql } from "@/lib/db/context";

export const STAFF_IDLE_SECONDS = 60 * 60; // 1 hour idle
export const STAFF_ABSOLUTE_SECONDS = 12 * 60 * 60; // 12 hours
export const APPLICANT_IDLE_SECONDS = 2 * 60 * 60;
export const APPLICANT_SESSION_SECONDS = 12 * 60 * 60;
export const REMEMBERED_SECONDS = 14 * 24 * 60 * 60;

export function sessionCookieName(): string {
  return config().APP_ENV === "production" ? "__Host-hub_session" : "hub_session";
}

export interface SessionRecord {
  id: string;
  userId: string;
  email: string;
  persistent: boolean;
  mfaVerifiedAt: Date | null;
  stepUpAt: Date | null;
}

export async function createSession(userId: string, opts: { persistent: boolean; staff: boolean; userAgent?: string | null }): Promise<void> {
  const token = randomToken(32);
  const lifetime = opts.staff ? STAFF_ABSOLUTE_SECONDS : opts.persistent ? REMEMBERED_SECONDS : APPLICANT_SESSION_SECONDS;
  const idle = opts.staff ? STAFF_IDLE_SECONDS : opts.persistent ? REMEMBERED_SECONDS : APPLICANT_IDLE_SECONDS;
  const persistent = opts.persistent && !opts.staff;
  await authSql()`
    insert into hub_auth.sessions (user_id, token_hash, expires_at, idle_timeout_seconds, persistent, user_agent)
    values (${userId}, ${hashSessionToken(token)}, now() + make_interval(secs => ${lifetime}), ${idle}, ${persistent}, ${opts.userAgent?.slice(0, 300) ?? null})`;
  await authSql()`update hub_auth.users set last_sign_in_at = now() where id = ${userId}`;
  const jar = await cookies();
  jar.set(sessionCookieName(), token, {
    httpOnly: true,
    secure: config().APP_ENV === "production",
    sameSite: "lax",
    path: "/",
    ...(persistent ? { maxAge: lifetime } : {}),
  });
}

export async function readSession(): Promise<SessionRecord | null> {
  const jar = await cookies();
  const token = jar.get(sessionCookieName())?.value;
  if (!token || token.length > 100) return null;
  const rows = await authSql()<{ id: string; user_id: string; email: string; persistent: boolean; mfa_verified_at: Date | null; step_up_at: Date | null; stale: boolean }[]>`
    select s.id, s.user_id, u.email, s.persistent, s.mfa_verified_at, s.step_up_at,
           s.last_seen_at < now() - interval '60 seconds' as stale
    from hub_auth.sessions s join hub_auth.users u on u.id = s.user_id
    where s.token_hash = ${hashSessionToken(token)} and s.revoked_at is null and u.disabled_at is null
      and s.expires_at > now() and s.last_seen_at + make_interval(secs => s.idle_timeout_seconds) > now()`;
  const row = rows[0];
  if (!row) return null;
  if (row.stale) {
    await authSql()`update hub_auth.sessions set last_seen_at = now() where id = ${row.id}`;
  }
  return { id: row.id, userId: row.user_id, email: row.email, persistent: row.persistent, mfaVerifiedAt: row.mfa_verified_at, stepUpAt: row.step_up_at };
}

export async function endSession(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(sessionCookieName())?.value;
  if (token) {
    await authSql()`update hub_auth.sessions set revoked_at = now() where token_hash = ${hashSessionToken(token)}`;
  }
  jar.delete(sessionCookieName());
}

export async function markMfaVerified(sessionId: string): Promise<void> {
  await authSql()`update hub_auth.sessions set mfa_verified_at = now(), step_up_at = now() where id = ${sessionId}`;
}

export async function markStepUp(sessionId: string): Promise<void> {
  await authSql()`update hub_auth.sessions set step_up_at = now() where id = ${sessionId}`;
}

export async function revokeAllSessions(userId: string): Promise<void> {
  await authSql()`update hub_auth.sessions set revoked_at = now() where user_id = ${userId} and revoked_at is null`;
}

export function stepUpFresh(session: SessionRecord, maxAgeSeconds = 10 * 60): boolean {
  return !!session.stepUpAt && Date.now() - session.stepUpAt.getTime() < maxAgeSeconds * 1000;
}
