import "server-only";
import { config } from "@/lib/config";
import { decryptField, hashGuardianToken, randomToken } from "@/lib/crypto";
import { defaultChapterId, withApplicant, withJobs } from "@/lib/db/context";
import { sendQueuedSoon } from "@/lib/email/notify-team";
import { enqueueEmail } from "@/lib/email/queue";
import { guardianRequest } from "@/lib/email/templates";
import { formatDate } from "@/lib/format";
import { currentNotice } from "./privacy";

/**
 * Sends a guardian acknowledgment link. NOTE: this does not verify legal guardianship; it only
 * records that someone with access to the email address read the notice and typed a name.
 * The process must be reviewed by an adult adviser before real use (docs/KNOWN_LIMITATIONS.md).
 *
 * The email goes out straight away. A second request within two minutes is refused (the first is
 * still on its way), and any older copy that hasn't been sent yet is replaced by the newest link.
 */
export const GUARDIAN_RESEND_COOLDOWN_SECONDS = 120;

export async function sendGuardianRequest(userId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const token = randomToken(32);
  const prepared = await withApplicant(userId, async (tx) => {
    const [g] = await tx<{ email_enc: string; email_hash: string }[]>`select email_enc, email_hash from hub.guardian_contacts where applicant_user_id = ${userId}`;
    const [p] = await tx<{ first_name: string }[]>`select first_name from hub.applicant_profiles where user_id = ${userId}`;
    if (!g || !p) return null;
    const [recent] = await tx<{ n: number }[]>`
      select count(*)::int as n from hub.guardian_acknowledgments
      where applicant_user_id = ${userId} and created_at > now() - make_interval(secs => ${GUARDIAN_RESEND_COOLDOWN_SECONDS})`;
    if ((recent?.n ?? 0) > 0) return "recent" as const;
    const notice = await currentNotice(tx, "guardian");
    await tx`select hub.create_guardian_request(${hashGuardianToken(token)}, ${notice.version}, ${g.email_hash}, 7)`;
    return { email: decryptField(g.email_enc)!, firstName: p.first_name };
  }).catch((e: Error) => {
    if (e.message.includes("rate_limited")) return "rate_limited" as const;
    if (e.message.includes("acknowledged")) return "acknowledged" as const;
    throw e;
  });
  if (prepared === "recent") return { ok: false, error: "We sent the email less than two minutes ago. Give it a few minutes, and ask them to check their spam folder." };
  if (prepared === "rate_limited") return { ok: false, error: "You've sent the maximum number of guardian emails. Contact the recruitment team for help." };
  if (prepared === "acknowledged") return { ok: false, error: "A guardian has already acknowledged." };
  if (!prepared) return { ok: false, error: "Add a parent or guardian's email first." };

  const url = `${config().APP_BASE_URL}/guardian/${token}`;
  const expires = formatDate(new Date(Date.now() + 7 * 86_400_000));
  const chapterId = await defaultChapterId();
  await withJobs(chapterId, async (tx) => {
    // Only the newest link needs to arrive; an older copy still waiting to be sent is replaced.
    await tx`update hub.outbound_emails set status = 'cancelled', last_error = 'Replaced by a newer guardian link'
             where template = 'guardian.request' and to_email = ${prepared.email.toLowerCase()} and status in ('queued', 'deferred')`;
    await enqueueEmail(tx, {
      to: prepared.email,
      userId: null,
      template: "guardian.request",
      rendered: guardianRequest(prepared.firstName, url, expires),
      priority: 1,
      key: `guardian:${hashGuardianToken(token)}`,
    });
  });
  sendQueuedSoon(chapterId);
  return { ok: true };
}
