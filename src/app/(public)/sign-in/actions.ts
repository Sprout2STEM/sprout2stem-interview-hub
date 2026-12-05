"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { requestSignInCode, verifySignInCode } from "@/lib/auth/codes";
import { createSession } from "@/lib/auth/session";
import { withStaff } from "@/lib/db/context";
import { clientKey, safeNext, userAgent } from "@/lib/request";

export interface SignInState {
  step: "email" | "code";
  email: string;
  error: string | null;
  devCode?: string;
  notice?: string;
}

const emailSchema = z.email({ error: "Enter a valid email address, like name@example.com." }).max(254);

/** One action drives both steps so the form always shows the step the server decided. */
export async function signInAction(prev: SignInState, form: FormData): Promise<SignInState> {
  return form.get("intent") === "verify" ? verifyCode(prev, form) : requestCode(prev, form);
}

async function requestCode(prev: SignInState, form: FormData): Promise<SignInState> {
  const parsed = emailSchema.safeParse(String(form.get("email") ?? "").trim());
  if (!parsed.success) return { ...prev, step: "email", error: parsed.error.issues[0]!.message };
  const res = await requestSignInCode(parsed.data, await clientKey());
  if (!res.ok) {
    const message = {
      rate_limited: "Too many codes were requested. Wait a few minutes and try again.",
      email_unavailable: "We couldn't send a sign-in email right now. Contact the recruitment team if this keeps happening.",
      budget_exhausted: "Sign-in emails are paused for today because the Hub reached its free sending limit. Try again tomorrow.",
    }[res.reason];
    return { step: "email", email: parsed.data, error: message };
  }
  return {
    step: "code",
    email: parsed.data.toLowerCase(),
    error: null,
    devCode: res.devCode,
    notice: res.devCode ? undefined : `We sent a 6-digit code to ${parsed.data}. It expires in 10 minutes.`,
  };
}

async function verifyCode(prev: SignInState, form: FormData): Promise<SignInState> {
  const code = String(form.get("code") ?? "");
  const email = String(form.get("email") ?? prev.email);
  const remember = form.get("remember") === "on";
  const res = await verifySignInCode(email, code);
  if (!res.ok) {
    const message = {
      invalid: "That code isn't right. Check the latest email and try again.",
      expired: "That code has expired. Request a new one.",
      locked: "Too many attempts. Request a new code.",
    }[res.reason];
    return { ...prev, email, error: message, step: res.reason === "invalid" ? "code" : "email" };
  }
  const isStaff = await withStaff(res.userId, async (tx) => {
    const rows = await tx`select 1 from hub.staff_members where user_id = ${res.userId} and chapter_id = hub.chapter() and status = 'active'`;
    return rows.length > 0;
  });
  await createSession(res.userId, { persistent: remember && !isStaff, staff: isStaff, userAgent: await userAgent() });
  const next = safeNext(form.get("next"), isStaff ? "/hub" : "/portal");
  redirect(isStaff && !next.startsWith("/hub") ? "/hub" : next);
}
