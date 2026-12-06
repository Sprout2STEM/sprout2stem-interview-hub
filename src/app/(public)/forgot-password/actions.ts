"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { finishChallenge, markChallengeVerified, readChallenge, startChallenge } from "@/lib/auth/challenge";
import { normalizeEmail, requestEmailCode, verifyEmailCode } from "@/lib/auth/codes";
import { codeErrors, sendErrors } from "@/lib/auth/finish-sign-in";
import { hashPassword, passwordProblem } from "@/lib/auth/password";
import { revokeAllSessions } from "@/lib/auth/session";
import { authSql } from "@/lib/db/context";
import { clientKey } from "@/lib/request";

export interface ResetState {
  step: "email" | "code" | "password";
  email: string;
  error: string | null;
  fieldErrors?: { password?: string; confirm?: string };
  notice?: string;
  devCode?: string;
  expiresAt?: number;
}

const VERIFIED_WINDOW_MS = 10 * 60 * 1000;

export async function resetAction(prev: ResetState, form: FormData): Promise<ResetState> {
  const intent = form.get("intent");
  if (intent === "verify") return verify(prev, form);
  if (intent === "resend") return resend(prev);
  if (intent === "password") return setPassword(prev, form);
  return start(form);
}

async function start(form: FormData): Promise<ResetState> {
  const email = normalizeEmail(String(form.get("email") ?? ""));
  if (!z.email().safeParse(email).success) return { step: "email", email, error: "Enter a valid email address, like name@example.com." };
  const [user] = await authSql()<{ id: string; disabled_at: Date | null }[]>`select id, disabled_at from hub_auth.users where email = ${email}`;
  const userId = user && !user.disabled_at ? user.id : null;
  await startChallenge("password_reset", email, { userId });
  return send(email, userId);
}

/** Behaves the same whether or not the account exists, so this page can't be used to find accounts. */
async function send(email: string, userId: string | null): Promise<ResetState> {
  const notice = `If ${email} has an account, we've sent it a 6-digit code. It expires in 1 minute.`;
  if (!userId) return { step: "code", email, error: null, notice, expiresAt: Date.now() + 60_000 };
  const res = await requestEmailCode(email, await clientKey(), "password_reset");
  if (!res.ok) return { step: "code", email, error: sendErrors[res.reason] };
  return { step: "code", email, error: null, devCode: res.devCode, expiresAt: res.expiresAt, notice: res.devCode ? undefined : notice };
}

async function resend(prev: ResetState): Promise<ResetState> {
  const challenge = await readChallenge("password_reset");
  if (!challenge) return { step: "email", email: prev.email, error: "That took too long. Enter your email again." };
  return send(challenge.email, challenge.user_id);
}

async function verify(prev: ResetState, form: FormData): Promise<ResetState> {
  const challenge = await readChallenge("password_reset");
  if (!challenge) return { step: "email", email: prev.email, error: "That took too long. Enter your email again." };
  const res = challenge.user_id
    ? await verifyEmailCode(challenge.email, String(form.get("code") ?? ""), "password_reset")
    : ({ ok: false, reason: "invalid" } as const);
  if (!res.ok) return { ...prev, step: "code", email: challenge.email, devCode: undefined, error: codeErrors[res.reason], expiresAt: res.reason === "invalid" ? prev.expiresAt : 0 };
  await markChallengeVerified(challenge.id);
  return { step: "password", email: challenge.email, error: null };
}

async function setPassword(prev: ResetState, form: FormData): Promise<ResetState> {
  const challenge = await readChallenge("password_reset");
  if (!challenge?.user_id || !challenge.verified_at || Date.now() - challenge.verified_at.getTime() > VERIFIED_WINDOW_MS) {
    return { step: "email", email: prev.email, error: "That took too long. Start again." };
  }
  const password = String(form.get("password") ?? "");
  const confirm = String(form.get("confirm") ?? "");
  const problem = passwordProblem(password, challenge.email);
  if (problem) return { step: "password", email: challenge.email, error: null, fieldErrors: { password: problem } };
  if (confirm !== password) return { step: "password", email: challenge.email, error: null, fieldErrors: { confirm: "The two passwords don't match." } };

  await authSql()`update hub_auth.users set password_hash = ${await hashPassword(password)}, password_changed_at = now(),
                  email_verified_at = coalesce(email_verified_at, now()) where id = ${challenge.user_id}`;
  await revokeAllSessions(challenge.user_id);
  await finishChallenge(challenge.id);
  redirect("/sign-in?reset=1");
}
