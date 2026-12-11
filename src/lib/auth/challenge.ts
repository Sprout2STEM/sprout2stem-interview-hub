import "server-only";
import { cookies } from "next/headers";
import { config } from "@/lib/config";
import { hmac, randomToken } from "@/lib/crypto";
import { authSql } from "@/lib/db/context";

export type ChallengePurpose = "sign_in" | "sign_up" | "password_reset" | "admin_setup";

export interface Challenge {
  id: string;
  purpose: ChallengePurpose;
  email: string;
  user_id: string | null;
  pending_hash: string | null;
  verified_at: Date | null;
}

const LIFETIME_SECONDS = 15 * 60;
const cookieName = () => (config().APP_ENV === "production" ? "__Host-hub_login" : "hub_login");
const tokenHash = (token: string) => hmac(config().SESSION_PEPPER, `challenge:${token}`);

/**
 * Starts a sign-in, sign-up or password-reset attempt. It proves to later steps (send code, resend,
 * verify) that the earlier step passed — for sign-in, that the password was right — without keeping
 * the password anywhere. The browser gets only a random token in an httpOnly cookie.
 */
export async function startChallenge(purpose: ChallengePurpose, email: string, opts: { userId?: string | null; pendingHash?: string | null } = {}): Promise<void> {
  const token = randomToken(32);
  const sql = authSql();
  await sql`update hub_auth.login_challenges set consumed_at = now() where email = ${email} and purpose = ${purpose} and consumed_at is null`;
  await sql`insert into hub_auth.login_challenges (purpose, email, user_id, token_hash, pending_hash, expires_at)
            values (${purpose}, ${email}, ${opts.userId ?? null}, ${tokenHash(token)}, ${opts.pendingHash ?? null}, now() + make_interval(secs => ${LIFETIME_SECONDS}))`;
  (await cookies()).set(cookieName(), token, {
    httpOnly: true, secure: config().APP_ENV === "production", sameSite: "lax", path: "/", maxAge: LIFETIME_SECONDS,
  });
}

/** The current, unexpired challenge for this purpose, or null. */
export async function readChallenge(purpose: ChallengePurpose): Promise<Challenge | null> {
  const token = (await cookies()).get(cookieName())?.value;
  if (!token) return null;
  const [row] = await authSql()<Challenge[]>`
    select id, purpose, email, user_id, pending_hash, verified_at from hub_auth.login_challenges
    where token_hash = ${tokenHash(token)} and purpose = ${purpose} and consumed_at is null and expires_at > now()`;
  return row ?? null;
}

export async function markChallengeVerified(id: string): Promise<void> {
  await authSql()`update hub_auth.login_challenges set verified_at = now() where id = ${id}`;
}

export async function finishChallenge(id: string): Promise<void> {
  await authSql()`update hub_auth.login_challenges set consumed_at = now() where id = ${id}`;
  (await cookies()).delete(cookieName());
}
