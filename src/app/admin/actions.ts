"use server";

import { redirect } from "next/navigation";
import {
  adminEmail, checkAdminPassword, endAdminSession, hasAdminPassword, requireAdmin, setAdminPassword, startAdminSession,
} from "@/lib/admin/auth";
import { finishChallenge, markChallengeVerified, readChallenge, startChallenge } from "@/lib/auth/challenge";
import { requestEmailCode, verifyEmailCode } from "@/lib/auth/codes";
import { codeErrors, sendErrors } from "@/lib/auth/finish-sign-in";
import { passwordProblem } from "@/lib/auth/password";
import { allow } from "@/lib/auth/rate-limit";
import { withApplicant } from "@/lib/db/context";
import { clientKey } from "@/lib/request";

const WRONG_PASSWORD = "That password is wrong.";
const TOO_MANY = "Too many tries. Wait 15 minutes and try again.";
const VERIFIED_WINDOW_MS = 10 * 60 * 1000;

// ───────────── Setting the password (first time, or "Forgot the password?") ─────────────

export interface AdminCodeState {
  step: "start" | "code" | "password";
  error: string | null;
  fieldErrors?: { password?: string; confirm?: string };
  devCode?: string;
  expiresAt?: number;
}

/**
 * One action for every step: email a code to the team Gmail, check it, then save the new password.
 * The code only ever goes to adminEmail(), never to an address typed on the page.
 */
export async function adminCodeAction(prev: AdminCodeState, fd: FormData): Promise<AdminCodeState> {
  const intent = fd.get("intent");
  const email = adminEmail();
  if (!email) return { step: "start", error: "The admin email address isn't set up on the server yet (ADMIN_EMAIL or SMTP_USER)." };

  if (intent === "send" || intent === "resend") {
    if (intent === "send") {
      // The first-time page can't be used to replace a password that exists: that's what "Forgot the password?" is for.
      if (fd.get("mode") !== "forgot" && (await hasAdminPassword())) redirect("/admin");
      await startChallenge("admin_setup", email);
    } else if (!(await readChallenge("admin_setup"))) {
      return { step: "start", error: "That took too long. Start again." };
    }
    const res = await requestEmailCode(email, await clientKey(), "admin_setup");
    if (!res.ok) return { step: intent === "send" ? "start" : "code", error: sendErrors[res.reason] };
    return { step: "code", error: null, devCode: res.devCode, expiresAt: res.expiresAt };
  }

  const challenge = await readChallenge("admin_setup");
  if (!challenge) return { step: "start", error: "That took too long. Start again." };

  if (intent === "verify") {
    const res = await verifyEmailCode(email, String(fd.get("code") ?? ""), "admin_setup");
    if (!res.ok) return { ...prev, step: "code", devCode: undefined, error: codeErrors[res.reason], expiresAt: res.reason === "invalid" ? prev.expiresAt : 0 };
    await markChallengeVerified(challenge.id);
    return { step: "password", error: null };
  }

  if (intent === "password") {
    if (!challenge.verified_at || Date.now() - challenge.verified_at.getTime() > VERIFIED_WINDOW_MS) {
      return { step: "start", error: "That took too long. Start again." };
    }
    const password = String(fd.get("password") ?? "");
    const problem = passwordProblem(password, email);
    if (problem) return { step: "password", error: null, fieldErrors: { password: problem } };
    if (String(fd.get("confirm") ?? "") !== password) return { step: "password", error: null, fieldErrors: { confirm: "The two passwords don't match." } };
    await setAdminPassword(password);
    await finishChallenge(challenge.id);
    await startAdminSession();
    redirect("/admin");
  }
  return { step: "start", error: null };
}

// ───────────── Signing in and out ─────────────

export interface SignInState {
  error: string | null;
}

export async function adminSignInAction(_prev: SignInState, fd: FormData): Promise<SignInState> {
  if (!(await allow(`admin:pw:${await clientKey()}`, 10, 900))) return { error: TOO_MANY };
  if (!(await hasAdminPassword())) redirect("/admin");
  if (!(await checkAdminPassword(String(fd.get("password") ?? "")))) return { error: WRONG_PASSWORD };
  await startAdminSession();
  redirect("/admin");
}

export async function adminSignOutAction(): Promise<void> {
  await endAdminSession();
  redirect("/admin");
}

// ───────────── Settings ─────────────

export interface ChangePasswordState {
  error: string | null;
  done?: boolean;
  fieldErrors?: { current?: string; password?: string; confirm?: string };
}

export async function changeAdminPasswordAction(_prev: ChangePasswordState, fd: FormData): Promise<ChangePasswordState> {
  await requireAdmin();
  if (!(await allow(`admin:pw:${await clientKey()}`, 10, 900))) return { error: TOO_MANY };
  if (!(await checkAdminPassword(String(fd.get("current") ?? "")))) return { error: null, fieldErrors: { current: WRONG_PASSWORD } };
  const password = String(fd.get("password") ?? "");
  const problem = passwordProblem(password, adminEmail() ?? "");
  if (problem) return { error: null, fieldErrors: { password: problem } };
  if (String(fd.get("confirm") ?? "") !== password) return { error: null, fieldErrors: { confirm: "The two passwords don't match." } };
  await setAdminPassword(password); // signs out every admin browser…
  await startAdminSession(); // …except this one
  return { error: null, done: true };
}

// ───────────── Requests ─────────────

function requestId(fd: FormData): string {
  const id = String(fd.get("id") ?? "");
  if (!/^[0-9a-f-]{36}$/.test(id)) redirect("/admin");
  return id;
}

export async function setHandledAction(fd: FormData): Promise<void> {
  const hash = await requireAdmin();
  const id = requestId(fd);
  await withApplicant(null, (tx) => tx`select hub.admin_set_handled(${hash}, ${id}, ${fd.get("handled") === "true"})`);
  redirect(`/admin/requests/${id}`);
}

export async function deleteRequestAction(fd: FormData): Promise<void> {
  const hash = await requireAdmin();
  const id = requestId(fd);
  await withApplicant(null, (tx) => tx`select hub.admin_delete_request(${hash}, ${id})`);
  redirect("/admin");
}
