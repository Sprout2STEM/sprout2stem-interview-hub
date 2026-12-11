"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { finishChallenge, readChallenge, startChallenge } from "@/lib/auth/challenge";
import { normalizeEmail, requestEmailCode, verifyEmailCode } from "@/lib/auth/codes";
import { codeErrors, finishSignIn, sendErrors } from "@/lib/auth/finish-sign-in";
import { verifyPassword } from "@/lib/auth/password";
import { allow } from "@/lib/auth/rate-limit";
import { authSql } from "@/lib/db/context";
import { clientKey } from "@/lib/request";

export interface SignInState {
  step: "password" | "code";
  email: string;
  error: string | null;
  notice?: string;
  devCode?: string;
  expiresAt?: number;
}

/**
 * Sign-in says exactly what's wrong (owner's decision, 2026-12-11). Signing up already tells you when
 * an email has an account, so naming the reason here reveals nothing new; guessing stays rate-limited.
 */
const SIGN_IN_ERRORS = {
  badEmail: "Enter a valid email address, like name@example.com.",
  noPassword: "Enter your password.",
  noAccount: "There's no account with that email address. Check the spelling, or click \"Create an account\" below.",
  passwordNotSet: "This account doesn't have a password yet. Click \"Forgot your password?\" below to set one.",
  wrongPassword: "That password is wrong. Try again, or click \"Forgot your password?\" to choose a new one.",
  disabled: "This account has been switched off. Ask the President or the coordinator to turn it back on.",
} as const;

/** One action drives every step so the form always shows the step the server decided. */
export async function signInAction(prev: SignInState, form: FormData): Promise<SignInState> {
  const intent = form.get("intent");
  if (intent === "verify") return verify(prev, form);
  if (intent === "resend") return resend(prev);
  return checkPassword(form);
}

async function checkPassword(form: FormData): Promise<SignInState> {
  const email = normalizeEmail(String(form.get("email") ?? ""));
  const password = String(form.get("password") ?? "");
  const fail = (error: string): SignInState => ({ step: "password", email, error });
  if (!z.email().safeParse(email).success) return fail(SIGN_IN_ERRORS.badEmail);
  if (!password) return fail(SIGN_IN_ERRORS.noPassword);

  const key = await clientKey();
  if (!(await allow(`pw:email:${email}`, 10, 900)) || !(await allow(`pw:client:${key}`, 30, 900))) {
    return fail("Too many sign-in attempts. Wait 15 minutes and try again.");
  }
  const [user] = await authSql()<{ id: string; password_hash: string | null; disabled_at: Date | null }[]>`
    select id, password_hash, disabled_at from hub_auth.users where email = ${email}`;
  if (!user) return fail(SIGN_IN_ERRORS.noAccount);
  // A switched-off account can't reset its password, so say so instead of sending it there.
  if (!user.password_hash) return fail(user.disabled_at ? SIGN_IN_ERRORS.disabled : SIGN_IN_ERRORS.passwordNotSet);
  if (!(await verifyPassword(user.password_hash, password))) return fail(SIGN_IN_ERRORS.wrongPassword);
  // Only after the right password, so a guess can't learn that an account is switched off.
  if (user.disabled_at) return fail(SIGN_IN_ERRORS.disabled);

  await startChallenge("sign_in", email, { userId: user.id });
  return send(email, key);
}

async function send(email: string, key: string): Promise<SignInState> {
  const res = await requestEmailCode(email, key, "sign_in");
  if (!res.ok) return { step: "code", email, error: sendErrors[res.reason] };
  return {
    step: "code", email, error: null, devCode: res.devCode, expiresAt: res.expiresAt,
    notice: res.devCode ? undefined : `We sent a 6-digit verification code to ${email}. It expires in 1 minute.`,
  };
}

async function resend(prev: SignInState): Promise<SignInState> {
  const challenge = await readChallenge("sign_in");
  if (!challenge) return { step: "password", email: prev.email, error: "Your sign-in timed out. Enter your password again." };
  return send(challenge.email, await clientKey());
}

async function verify(prev: SignInState, form: FormData): Promise<SignInState> {
  const challenge = await readChallenge("sign_in");
  if (!challenge || !challenge.user_id) return { step: "password", email: prev.email, error: "Your sign-in timed out. Enter your password again." };
  const res = await verifyEmailCode(challenge.email, String(form.get("code") ?? ""), "sign_in");
  if (!res.ok) return { ...prev, step: "code", email: challenge.email, devCode: undefined, error: codeErrors[res.reason], expiresAt: res.reason === "invalid" ? prev.expiresAt : 0 };
  await finishChallenge(challenge.id);
  redirect(await finishSignIn(challenge.user_id, { remember: form.get("remember") === "on", next: form.get("next") }));
}
