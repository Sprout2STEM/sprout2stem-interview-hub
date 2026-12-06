"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { finishChallenge, readChallenge, startChallenge } from "@/lib/auth/challenge";
import { normalizeEmail, requestEmailCode, verifyEmailCode } from "@/lib/auth/codes";
import { codeErrors, finishSignIn, sendErrors } from "@/lib/auth/finish-sign-in";
import { hashPassword, passwordProblem } from "@/lib/auth/password";
import { authSql } from "@/lib/db/context";
import { clientKey } from "@/lib/request";

export interface SignUpState {
  step: "details" | "code";
  email: string;
  error: string | null;
  fieldErrors?: { email?: string; password?: string; confirm?: string };
  notice?: string;
  devCode?: string;
  expiresAt?: number;
}

export async function signUpAction(prev: SignUpState, form: FormData): Promise<SignUpState> {
  const intent = form.get("intent");
  if (intent === "verify") return verify(prev, form);
  if (intent === "resend") return resend(prev);
  return details(form);
}

async function details(form: FormData): Promise<SignUpState> {
  const email = normalizeEmail(String(form.get("email") ?? ""));
  const password = String(form.get("password") ?? "");
  const confirm = String(form.get("confirm") ?? "");
  const fieldErrors: NonNullable<SignUpState["fieldErrors"]> = {};
  if (!z.email().safeParse(email).success || email.length > 254) fieldErrors.email = "Enter a valid email address, like name@example.com.";
  const problem = passwordProblem(password, email);
  if (problem) fieldErrors.password = problem;
  if (!problem && confirm !== password) fieldErrors.confirm = "The two passwords don't match.";
  if (Object.keys(fieldErrors).length) return { step: "details", email, error: "Check the highlighted fields.", fieldErrors };

  const [existing] = await authSql()<{ password_hash: string | null }[]>`select password_hash from hub_auth.users where email = ${email}`;
  if (existing?.password_hash) {
    return { step: "details", email, error: "An account with this email already exists. Sign in instead, or use \"Forgot your password?\" on the sign-in page." };
  }
  await startChallenge("sign_up", email, { pendingHash: await hashPassword(password) });
  return send(email);
}

async function send(email: string): Promise<SignUpState> {
  const res = await requestEmailCode(email, await clientKey(), "sign_up");
  if (!res.ok) return { step: "code", email, error: sendErrors[res.reason] };
  return {
    step: "code", email, error: null, devCode: res.devCode, expiresAt: res.expiresAt,
    notice: res.devCode ? undefined : `We sent a 6-digit verification code to ${email}. It expires in 1 minute.`,
  };
}

async function resend(prev: SignUpState): Promise<SignUpState> {
  const challenge = await readChallenge("sign_up");
  if (!challenge) return { step: "details", email: prev.email, error: "That took too long. Enter your details again." };
  return send(challenge.email);
}

async function verify(prev: SignUpState, form: FormData): Promise<SignUpState> {
  const challenge = await readChallenge("sign_up");
  if (!challenge?.pending_hash) return { step: "details", email: prev.email, error: "That took too long. Enter your details again." };
  const res = await verifyEmailCode(challenge.email, String(form.get("code") ?? ""), "sign_up");
  if (!res.ok) return { ...prev, step: "code", email: challenge.email, devCode: undefined, error: codeErrors[res.reason], expiresAt: res.reason === "invalid" ? prev.expiresAt : 0 };

  // A verified email may claim an account that has no password yet (e.g. a staff invitation).
  const [user] = await authSql()<{ id: string }[]>`
    insert into hub_auth.users (email, password_hash, password_changed_at, email_verified_at)
    values (${challenge.email}, ${challenge.pending_hash}, now(), now())
    on conflict (email) do update set password_hash = excluded.password_hash, password_changed_at = now(), email_verified_at = now()
      where hub_auth.users.password_hash is null
    returning id`;
  await finishChallenge(challenge.id);
  if (!user) return { step: "details", email: challenge.email, error: "An account with this email already exists. Sign in instead." };
  redirect(await finishSignIn(user.id, { remember: false, next: form.get("next") }));
}
