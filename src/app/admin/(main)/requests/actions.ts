"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/admin/auth";
import { queueEmails } from "@/lib/booking/notify";
import { decisionEmail, isOutcome } from "@/lib/decisions/emails";
import { defaultChapterId, withApplicant } from "@/lib/db/context";
import { sendQueuedSoon } from "@/lib/email/notify-team";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** "validation: write your name" becomes "Write your name."; anything else is a generic message. */
function friendlyError(e: unknown): string {
  const reason = ((e as Error).message ?? "").match(/^validation: (.+)$/)?.[1];
  return reason ? reason.charAt(0).toUpperCase() + reason.slice(1) + "." : "Something went wrong. Please try again.";
}

export interface ScorecardState {
  error: string | null;
  done?: string;
  /** Changes on every successful save, so the form knows to clear itself. */
  savedAt?: number;
}

/** Saves the scorecard of the interviewer who typed their name: a draft, or submitted. */
export async function saveScorecardAction(_prev: ScorecardState, fd: FormData): Promise<ScorecardState> {
  const hash = await requireAdmin();
  const request = String(fd.get("request") ?? "");
  if (!UUID.test(request)) return { error: "Something went wrong. Please reload the page." };
  const scorer = String(fd.get("scorer") ?? "").trim();
  const submit = fd.get("intent") === "submit";
  const scores = fd.getAll("criterion").map(String).filter((id) => UUID.test(id)).map((id) => {
    const score = fd.get(`score:${id}`);
    return { criterion_id: id, score: score ? Number(score) : null, note: String(fd.get(`note:${id}`) ?? "").trim() };
  });
  const recommendation = String(fd.get("recommendation") ?? "") || null;
  const summary = String(fd.get("summary") ?? "").trim();
  try {
    await withApplicant(null, (tx) => tx`
      select hub.admin_save_scorecard(${hash}, ${request}, ${scorer}, ${tx.json(scores as never)}, ${recommendation}, ${summary}, ${submit})`);
  } catch (e) {
    return { error: friendlyError(e) };
  }
  revalidatePath(`/admin/requests/${request}`);
  return { error: null, done: submit ? `${scorer}'s scorecard is submitted.` : `${scorer}'s draft is saved.`, savedAt: Date.now() };
}

export async function deleteScorecardAction(fd: FormData): Promise<void> {
  const hash = await requireAdmin();
  const request = String(fd.get("request") ?? "");
  const scorecard = String(fd.get("scorecard") ?? "");
  if (UUID.test(scorecard)) {
    await withApplicant(null, (tx) => tx`select hub.admin_delete_scorecard(${hash}, ${scorecard})`).catch(() => {});
  }
  redirect(UUID.test(request) ? `/admin/requests/${request}` : "/admin");
}

export interface DecisionState {
  error: string | null;
}

/**
 * Records the decision and, in the same transaction, queues the email to the applicant (and a copy
 * to their guardian if they're under 18), so a decision is never saved without its email or sent twice.
 */
export async function sendDecisionAction(_prev: DecisionState, fd: FormData): Promise<DecisionState> {
  const hash = await requireAdmin();
  const request = String(fd.get("request") ?? "");
  const outcome = fd.get("outcome");
  const note = String(fd.get("note") ?? "").trim();
  if (!UUID.test(request)) return { error: "Something went wrong. Please reload the page." };
  if (!isOutcome(outcome)) return { error: "Choose a decision." };
  try {
    await withApplicant(null, async (tx) => {
      const [r] = await tx<{ first_name: string; email: string; guardian_email: string | null; department: string }[]>`
        select * from hub.admin_decide(${hash}, ${request}, ${outcome}, ${note})`;
      if (!r) throw new Error("not_found");
      const email = (forGuardian: boolean) => decisionEmail({ outcome, firstName: r.first_name, department: r.department, note, forGuardian });
      await queueEmails(tx, [r.email], `decision.${outcome}`, email(false), `decision:${request}`);
      if (r.guardian_email) await queueEmails(tx, [r.guardian_email], `decision.${outcome}`, email(true), `decision:${request}:guardian`);
    });
  } catch (e) {
    return { error: friendlyError(e) };
  }
  sendQueuedSoon(await defaultChapterId());
  revalidatePath(`/admin/requests/${request}`);
  revalidatePath("/admin");
  return { error: null };
}
