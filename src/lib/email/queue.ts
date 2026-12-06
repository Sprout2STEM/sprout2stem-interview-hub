import "server-only";
import { config } from "@/lib/config";
import { withJobs, type Tx } from "@/lib/db/context";
import { isReservedAddress, RESERVED_ADDRESS_REASON, sendEmail } from "./provider";
import type { Rendered } from "./templates";

/** Priority 0 = security/sign-in, 1 = interview logistics, 2 = decisions, 3 = digests and reminders. */
export type Priority = 0 | 1 | 2 | 3;

/**
 * Queues an email inside the caller's transaction. The idempotency key makes repeated calls
 * (retries, double clicks, re-run jobs) produce exactly one queued message.
 */
export async function enqueueEmail(
  tx: Tx,
  input: { to: string; userId: string | null; template: string; rendered: Rendered; priority: Priority; key: string; at?: Date },
): Promise<void> {
  await tx`select hub.enqueue_email(${input.to}, ${input.userId}, ${input.template}, ${input.rendered.subject},
                                    ${input.rendered.text}, ${input.priority}, ${input.key}, ${input.at ?? new Date()})`;
}

const P0_RESERVE = 30;

export interface BudgetState {
  sentToday: number;
  sentMonth: number;
  dailyLimit: number;
  monthlyLimit: number;
}

export async function emailBudget(tx: Tx): Promise<BudgetState> {
  const c = config();
  const [row] = await tx<{ today: number; month: number }[]>`
    select count(*) filter (where sent_at >= date_trunc('day', now()))::int as today,
           count(*) filter (where sent_at >= date_trunc('month', now()))::int as month
    from hub.outbound_emails where status in ('sent', 'sending')`;
  return { sentToday: row?.today ?? 0, sentMonth: row?.month ?? 0, dailyLimit: c.EMAIL_DAILY_LIMIT, monthlyLimit: c.EMAIL_MONTHLY_LIMIT };
}

function allowed(b: BudgetState, priority: number): boolean {
  if (b.sentMonth >= b.monthlyLimit || b.sentToday >= b.dailyLimit) return false;
  if (priority > 0 && b.sentToday >= b.dailyLimit - P0_RESERVE) return false;
  return true;
}

/**
 * Sends queued messages for one chapter, highest priority first, within the daily/monthly limits.
 * Rows are locked (SKIP LOCKED) and moved to "sending" before the provider call, so two workers
 * can never send the same message; the provider idempotency key covers crashes mid-send.
 */
export async function processEmailQueue(chapterId: string, maxBatch = 20): Promise<{ sent: number; manual: number; deferred: number; failed: number; skipped: number }> {
  const result = { sent: 0, manual: 0, deferred: 0, failed: 0, skipped: 0 };
  const claimed = await withJobs(chapterId, async (tx) => {
    const budget = await emailBudget(tx);
    const rows = await tx<{ id: string; to_email: string; subject: string; body_text: string; priority: number; idempotency_key: string; attempts: number }[]>`
      select id, to_email, subject, body_text, priority, idempotency_key, attempts
      from hub.outbound_emails
      where status in ('queued', 'deferred') and scheduled_for <= now()
      order by priority, scheduled_for
      limit ${maxBatch}
      for update skip locked`;
    const toSend: Array<(typeof rows)[number]> = [];
    let projected = { ...budget };
    for (const r of rows) {
      // With a real provider, never send to invented test addresses (the demonstration's accounts).
      if (config().EMAIL_PROVIDER !== "manual" && isReservedAddress(r.to_email)) {
        await tx`update hub.outbound_emails set status = 'cancelled', last_error = ${RESERVED_ADDRESS_REASON} where id = ${r.id}`;
        result.skipped++;
        continue;
      }
      if (config().EMAIL_PROVIDER !== "manual" && !allowed(projected, r.priority)) {
        await tx`update hub.outbound_emails set status = 'deferred', scheduled_for = date_trunc('day', now()) + interval '1 day' + interval '7 hours' where id = ${r.id}`;
        result.deferred++;
        continue;
      }
      await tx`update hub.outbound_emails set status = 'sending', attempts = attempts + 1 where id = ${r.id}`;
      projected = { ...projected, sentToday: projected.sentToday + 1, sentMonth: projected.sentMonth + 1 };
      toSend.push(r);
    }
    return toSend;
  });

  for (const r of claimed) {
    const res = await sendEmail({ to: r.to_email, subject: r.subject, text: r.body_text, idempotencyKey: r.idempotency_key });
    await withJobs(chapterId, async (tx) => {
      if (res.status === "sent") {
        await tx`update hub.outbound_emails set status = 'sent', sent_at = now(), provider = ${res.provider}, provider_message_id = ${res.providerMessageId}, last_error = null where id = ${r.id}`;
        result.sent++;
      } else if (res.status === "manual") {
        await tx`update hub.outbound_emails set status = 'manual', provider = 'manual' where id = ${r.id}`;
        result.manual++;
      } else if (res.status === "skipped") {
        await tx`update hub.outbound_emails set status = 'cancelled', last_error = ${res.reason} where id = ${r.id}`;
        result.skipped++;
      } else {
        const giveUp = !res.retryable || r.attempts + 1 >= 3;
        await tx`update hub.outbound_emails
                 set status = ${giveUp ? "failed" : "queued"}, last_error = ${res.error},
                     scheduled_for = now() + interval '10 minutes'
                 where id = ${r.id}`;
        result.failed++;
      }
    });
  }
  return result;
}
