"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ACCESS_PROBLEMS } from "./messages";
import { accessCodeHash, INVITE_COOKIE, normalizeAccessCode } from "@/lib/access-code";
import { allow } from "@/lib/auth/rate-limit";
import { getViewer } from "@/lib/auth/viewer";
import { config } from "@/lib/config";
import { withApplicant } from "@/lib/db/context";
import { clientKey } from "@/lib/request";

export interface ApplyState {
  error: string | null;
  department?: string;
}

/**
 * Checks an application password without using it. If it's good, a short-lived cookie remembers it
 * (as a hash) while the applicant signs in or creates an account; /apply/continue then uses it.
 */
export async function checkAccessCode(_prev: ApplyState, form: FormData): Promise<ApplyState> {
  if (!(await allow(`apply-code:${await clientKey()}`, 10, 900))) return { error: "Too many tries. Wait 15 minutes, then try again." };
  const viewer = await getViewer();
  if (viewer?.staff) return { error: ACCESS_PROBLEMS.staff! };
  const code = normalizeAccessCode(String(form.get("code") ?? ""));
  if (!code) return { error: ACCESS_PROBLEMS.wrong! };
  const hash = accessCodeHash(code);
  const [s] = await withApplicant(viewer?.userId ?? null, (tx) =>
    tx<{ status: string; department: string | null }[]>`select status, department from hub.invite_status(${hash})`);
  if (s?.status !== "ok") return { error: ACCESS_PROBLEMS[s?.status ?? "wrong"] ?? ACCESS_PROBLEMS.wrong! };
  (await cookies()).set(INVITE_COOKIE, hash, {
    httpOnly: true, sameSite: "lax", secure: config().APP_ENV === "production", path: "/", maxAge: 2 * 60 * 60,
  });
  if (viewer) redirect("/apply/continue");
  return { error: null, department: s.department ?? "department" };
}
