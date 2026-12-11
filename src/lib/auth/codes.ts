import "server-only";
import { config } from "@/lib/config";
import { canShowSignInCodes } from "@/lib/auth/demo";
import { hashCode, safeEqual, sixDigitCode } from "@/lib/crypto";
import { authSql, defaultChapterId, withJobs } from "@/lib/db/context";
import { emailBudget } from "@/lib/email/queue";
import { sendEmail } from "@/lib/email/provider";
import { verificationCode } from "@/lib/email/templates";
import { allow } from "./rate-limit";

export type CodePurpose = "sign_in" | "sign_up" | "password_reset" | "step_up" | "admin_setup";

/** Sign-in, sign-up and password-reset codes last one minute; the account-deletion check and the /admin password code, ten. */
export const CODE_TTL_SECONDS: Record<CodePurpose, number> = { sign_in: 60, sign_up: 60, password_reset: 60, step_up: 600, admin_setup: 600 };
export const MAX_ATTEMPTS = 5;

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

export type RequestCodeResult =
  | { ok: true; devCode?: string; expiresAt: number }
  | { ok: false; reason: "rate_limited" | "email_unavailable" | "budget_exhausted" };

export type VerifyCodeResult = { ok: true } | { ok: false; reason: "invalid" | "expired" | "locked" };

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

/**
 * Creates a single-use code and emails it. The plaintext code is never stored: only an HMAC is kept,
 * and the email is sent directly (not left in the outbox) so staff can never read codes. A new code
 * replaces any earlier unused one for the same purpose.
 */
export async function requestEmailCode(rawEmail: string, clientKey: string, purpose: CodePurpose): Promise<RequestCodeResult> {
  const email = normalizeEmail(rawEmail);
  const okEmail = await allow(`code:email:${email}`, 10, 3600);
  const okClient = await allow(`code:client:${clientKey}`, 30, 3600);
  if (!okEmail || !okClient) return { ok: false, reason: "rate_limited" };

  const code = sixDigitCode();
  const ttl = CODE_TTL_SECONDS[purpose];
  const sql = authSql();
  await sql`update hub_auth.email_codes set consumed_at = now() where email = ${email} and purpose = ${purpose} and consumed_at is null`;
  const [row] = await sql<{ expires_at: Date }[]>`
    insert into hub_auth.email_codes (email, purpose, code_hash, expires_at)
    values (${email}, ${purpose}, ${hashCode(email, code)}, now() + make_interval(secs => ${ttl}))
    returning expires_at`;
  const expiresAt = row!.expires_at.getTime();

  if (await canShowSignInCodes(email)) return { ok: true, devCode: code, expiresAt };
  if (config().EMAIL_PROVIDER === "manual") return { ok: false, reason: "email_unavailable" };

  const chapterId = await defaultChapterId();
  const key = `auth:${purpose}:${email}:${Date.now()}`;
  const budgetOk = await withJobs(chapterId, async (tx) => {
    const b = await emailBudget(tx);
    if (b.sentToday >= b.dailyLimit || b.sentMonth >= b.monthlyLimit) return false;
    // Record the send for budget accounting WITHOUT the code itself.
    await tx`select hub.enqueue_email(${email}, null, 'auth.code', 'Verification code', '(verification code — content not stored)', 0, ${key}, now())`;
    await tx`update hub.outbound_emails set status = 'sending' where idempotency_key = ${key}`;
    return true;
  });
  if (!budgetOk) return { ok: false, reason: "budget_exhausted" };

  const rendered = verificationCode(code, purpose, ttl);
  const res = await sendEmail({ to: email, subject: rendered.subject, text: rendered.text, idempotencyKey: key });
  await withJobs(chapterId, async (tx) => {
    if (res.status === "sent") {
      await tx`update hub.outbound_emails set status = 'sent', sent_at = now(), provider = ${res.provider}, provider_message_id = ${res.providerMessageId} where idempotency_key = ${key}`;
    } else if (res.status === "skipped") {
      await tx`update hub.outbound_emails set status = 'cancelled', last_error = ${res.reason} where idempotency_key = ${key}`;
    } else {
      await tx`update hub.outbound_emails set status = 'failed', last_error = ${res.status === "failed" ? res.error : "not sent"} where idempotency_key = ${key}`;
    }
  });
  return res.status === "sent" ? { ok: true, expiresAt } : { ok: false, reason: "email_unavailable" };
}

/** Checks the newest unused code for this email and purpose, and uses it up if it matches. */
export async function verifyEmailCode(rawEmail: string, rawCode: string, purpose: CodePurpose): Promise<VerifyCodeResult> {
  const email = normalizeEmail(rawEmail);
  const code = rawCode.replace(/\D/g, "");
  const sql = authSql();
  const rows = await sql<{ id: string; code_hash: string; attempts: number; expired: boolean }[]>`
    select id, code_hash, attempts, expires_at < now() as expired
    from hub_auth.email_codes
    where email = ${email} and purpose = ${purpose} and consumed_at is null
    order by created_at desc limit 1`;
  const row = rows[0];
  if (!row) return { ok: false, reason: "invalid" };
  if (row.expired) return { ok: false, reason: "expired" };
  if (row.attempts >= MAX_ATTEMPTS) return { ok: false, reason: "locked" };
  await sql`update hub_auth.email_codes set attempts = attempts + 1 where id = ${row.id}`;
  if (code.length !== 6 || !safeEqual(row.code_hash, hashCode(email, code))) {
    return { ok: false, reason: row.attempts + 1 >= MAX_ATTEMPTS ? "locked" : "invalid" };
  }
  const consumed = await sql`update hub_auth.email_codes set consumed_at = now() where id = ${row.id} and consumed_at is null returning id`;
  return consumed.length ? { ok: true } : { ok: false, reason: "invalid" };
}

/** Account-deletion check for a signed-in applicant (a fresh code to their own email). */
export async function requestSignInCode(rawEmail: string, clientKey: string, purpose: "step_up" = "step_up"): Promise<RequestCodeResult> {
  return requestEmailCode(rawEmail, clientKey, purpose);
}

export async function verifySignInCode(rawEmail: string, rawCode: string, purpose: "step_up" = "step_up"): Promise<{ ok: true; userId: string } | { ok: false; reason: "invalid" | "expired" | "locked" }> {
  const res = await verifyEmailCode(rawEmail, rawCode, purpose);
  if (!res.ok) return res;
  const [u] = await authSql()<{ id: string; disabled_at: Date | null }[]>`select id, disabled_at from hub_auth.users where email = ${normalizeEmail(rawEmail)}`;
  if (!u || u.disabled_at) return { ok: false, reason: "invalid" };
  return { ok: true, userId: u.id };
}

export async function ensureUser(rawEmail: string): Promise<string> {
  const email = normalizeEmail(rawEmail);
  const [row] = await authSql()<{ id: string }[]>`
    insert into hub_auth.users (email) values (${email}) on conflict (email) do update set email = excluded.email returning id`;
  return row!.id;
}
