import "server-only";
import { createSession } from "@/lib/auth/session";
import { authSql, withStaff } from "@/lib/db/context";
import { safeNext, userAgent } from "@/lib/request";

/** Creates the session after every check has passed and returns where to send the person. */
export async function finishSignIn(userId: string, opts: { remember: boolean; next: unknown }): Promise<string> {
  const isStaff = await withStaff(userId, async (tx) => {
    const rows = await tx`select 1 from hub.staff_members where user_id = ${userId} and chapter_id = hub.chapter() and status = 'active'`;
    return rows.length > 0;
  });
  await authSql()`update hub_auth.users set last_sign_in_at = now() where id = ${userId}`;
  await createSession(userId, { persistent: opts.remember && !isStaff, staff: isStaff, userAgent: await userAgent() });
  const next = safeNext(opts.next, isStaff ? "/hub" : "/portal");
  if (isStaff) return next.startsWith("/hub") ? next : "/hub";
  return next.startsWith("/hub") ? "/portal" : next;
}

export const codeErrors = {
  invalid: "That code isn't right. Check the newest email and try again.",
  expired: "That code has expired. Choose \"Resend verification code\" to get a new one.",
  locked: "Too many wrong attempts. Choose \"Resend verification code\" to get a new one.",
} as const;

export const sendErrors = {
  rate_limited: "Too many codes were requested. Wait a few minutes and try again.",
  email_unavailable: "We couldn't send the email right now. Try again in a minute, or contact the recruitment team if it keeps happening.",
  budget_exhausted: "Verification emails are paused for today because the Hub reached its free sending limit. Try again tomorrow.",
} as const;
