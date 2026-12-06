import "server-only";
import { config } from "@/lib/config";
import { canShowSignInCodes } from "@/lib/auth/demo";
import { hashCode, safeEqual, sixDigitCode } from "@/lib/crypto";
import { authSql, defaultChapterId, withJobs } from "@/lib/db/context";
import { emailBudget } from "@/lib/email/queue";
import { sendEmail } from "@/lib/email/provider";
import { signInCode } from "@/lib/email/templates";
import { allow } from "./rate-limit";

export const CODE_TTL_MINUTES = 10;
export const MAX_ATTEMPTS = 5;

export type RequestCodeResult =
  | { ok: true; devCode?: string }
  | { ok: false; reason: "rate_limited" | "email_unavailable" | "budget_exhausted" };

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

/**
 * Creates a single-use sign-in code. The plaintext code is never stored: only an HMAC is kept,
 * and the email itself is sent directly (not left in the outbox) so staff can never read codes.
 */
export async function requestSignInCode(rawEmail: string, clientKey: string, purpose: "sign_in" | "step_up" = "sign_in"): Promise<RequestCodeResult> {
  const email = normalizeEmail(rawEmail);
  const okEmail = await allow(`code:email:${email}`, 5, 3600);
  const okClient = await allow(`code:client:${clientKey}`, 20, 3600);
  if (!okEmail || !okClient) return { ok: false, reason: "rate_limited" };

  const code = sixDigitCode();
  await authSql()`
    insert into hub_auth.email_codes (email, purpose, code_hash, expires_at)
    values (${email}, ${purpose}, ${hashCode(email, code)}, now() + make_interval(mins => ${CODE_TTL_MINUTES}))`;

  if (await canShowSignInCodes()) return { ok: true, devCode: code };
  if (config().EMAIL_PROVIDER === "manual") return { ok: false, reason: "email_unavailable" };

  const chapterId = await defaultChapterId();
  const key = `auth:${purpose}:${email}:${Date.now()}`;
  const budgetOk = await withJobs(chapterId, async (tx) => {
    const b = await emailBudget(tx);
    if (b.sentToday >= b.dailyLimit || b.sentMonth >= b.monthlyLimit) return false;
    // Record the send for budget accounting WITHOUT the code itself.
    await tx`select hub.enqueue_email(${email}, null, 'auth.code', 'Sign-in code', '(sign-in code — content not stored)', 0, ${key}, now())`;
    await tx`update hub.outbound_emails set status = 'sending' where idempotency_key = ${key}`;
    return true;
  });
  if (!budgetOk) return { ok: false, reason: "budget_exhausted" };

  const rendered = signInCode(code);
  const res = await sendEmail({ to: email, subject: rendered.subject, text: rendered.text, idempotencyKey: key });
  await withJobs(chapterId, async (tx) => {
    if (res.status === "sent") {
      await tx`update hub.outbound_emails set status = 'sent', sent_at = now(), provider = ${res.provider}, provider_message_id = ${res.providerMessageId} where idempotency_key = ${key}`;
    } else {
      await tx`update hub.outbound_emails set status = 'failed', last_error = ${res.status === "failed" ? res.error : "not sent"} where idempotency_key = ${key}`;
    }
  });
  return res.status === "sent" ? { ok: true } : { ok: false, reason: "email_unavailable" };
}

export type VerifyResult = { ok: true; userId: string; email: string; created: boolean } | { ok: false; reason: "invalid" | "expired" | "locked" };

export async function verifySignInCode(rawEmail: string, rawCode: string, purpose: "sign_in" | "step_up" = "sign_in"): Promise<VerifyResult> {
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
  if (consumed.length === 0) return { ok: false, reason: "invalid" };

  const existing = await sql<{ id: string; disabled_at: Date | null }[]>`select id, disabled_at from hub_auth.users where email = ${email}`;
  if (existing[0]) {
    if (existing[0].disabled_at) return { ok: false, reason: "locked" };
    return { ok: true, userId: existing[0].id, email, created: false };
  }
  if (purpose === "step_up") return { ok: false, reason: "invalid" };
  const [created] = await sql<{ id: string }[]>`insert into hub_auth.users (email) values (${email}) on conflict (email) do update set email = excluded.email returning id`;
  return { ok: true, userId: created!.id, email, created: true };
}

export async function ensureUser(rawEmail: string): Promise<string> {
  const email = normalizeEmail(rawEmail);
  const [row] = await authSql()<{ id: string }[]>`
    insert into hub_auth.users (email) values (${email}) on conflict (email) do update set email = excluded.email returning id`;
  return row!.id;
}
