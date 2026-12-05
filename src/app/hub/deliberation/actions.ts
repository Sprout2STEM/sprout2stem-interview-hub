"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireStaff } from "@/lib/auth/viewer";
import { withStaff } from "@/lib/db/context";
import { zonedLocalToUtc } from "@/lib/format";
import { staffError } from "@/lib/staff/errors";

export interface S { error: string | null; ok?: string | null }

export async function addEntryAction(_prev: S, form: FormData): Promise<S> {
  const viewer = await requireStaff();
  const p = z.object({ application_id: z.uuid(), summary: z.string().trim().min(10, "Summarize the discussion in at least a sentence.").max(4000), participants: z.string().trim().max(500).optional() }).safeParse(Object.fromEntries(form));
  if (!p.success) return { error: p.error.issues[0]!.message };
  try {
    await withStaff(viewer.userId, async (tx) => {
      await tx`insert into hub.deliberation_entries (chapter_id, application_id, summary, participants, author_staff_id)
               values (hub.chapter(), ${p.data.application_id}, ${p.data.summary}, ${p.data.participants ?? ""}, hub.my_staff_id())`;
      await tx`select hub.audit('deliberation.recorded', 'application', ${p.data.application_id})`;
    });
  } catch (e) {
    return { error: staffError(e) };
  }
  revalidatePath(`/hub/deliberation/${p.data.application_id}`);
  return { error: null, ok: "Discussion recorded." };
}

export async function proposeAction(_prev: S, form: FormData): Promise<S> {
  const viewer = await requireStaff({ roles: ["president", "department_lead"] });
  const p = z.object({
    application_id: z.uuid(), track_id: z.uuid().optional().or(z.literal("")),
    outcome: z.enum(["accept", "waitlist", "decline"], { error: "Choose an outcome." }),
    rationale: z.string().trim().min(20, "Write a rationale of at least 20 characters that cites the evidence.").max(4000),
  }).safeParse(Object.fromEntries(form));
  if (!p.success) return { error: p.error.issues[0]!.message };
  try {
    await withStaff(viewer.userId, async (tx) => {
      await tx`insert into hub.decision_proposals (chapter_id, application_id, track_id, outcome, rationale, proposed_by_staff_id)
               values (hub.chapter(), ${p.data.application_id}, ${p.data.track_id || null}, ${p.data.outcome}, ${p.data.rationale}, hub.my_staff_id())`;
      await tx`select hub.audit('decision.proposed', 'application', ${p.data.application_id}, ${tx.json({ outcome: p.data.outcome })})`;
      await tx`select hub.notify_role('president', 'decision.proposed', 'A decision was proposed', 'Review it in deliberation.', ${`/hub/deliberation/${p.data.application_id}`})`;
    });
  } catch (e) {
    return { error: staffError(e) };
  }
  revalidatePath(`/hub/deliberation/${p.data.application_id}`);
  return { error: null, ok: "Proposal recorded for the President." };
}

export async function finalizeAction(_prev: S, form: FormData): Promise<S> {
  const viewer = await requireStaff({ roles: ["president"] });
  const p = z.object({
    application_id: z.uuid(), track_id: z.uuid().optional().or(z.literal("")),
    outcome: z.enum(["accept", "waitlist", "decline"], { error: "Choose an outcome." }),
    rationale: z.string().trim().min(20, "Write a rationale of at least 20 characters.").max(4000),
    waitlist_rank: z.coerce.number().int().min(1).max(500).optional().or(z.literal("")),
  }).safeParse(Object.fromEntries(form));
  if (!p.success) return { error: p.error.issues[0]!.message };
  if (p.data.outcome === "accept" && !p.data.track_id) return { error: "Choose the department this applicant is accepted into." };
  try {
    await withStaff(viewer.userId, (tx) =>
      tx`select hub.finalize_decision(${p.data.application_id}, ${p.data.outcome}, ${p.data.track_id || null}, ${p.data.rationale},
                                      ${p.data.waitlist_rank === "" || p.data.waitlist_rank === undefined ? null : p.data.waitlist_rank})`);
  } catch (e) {
    return { error: staffError(e) };
  }
  revalidatePath(`/hub/deliberation/${p.data.application_id}`);
  revalidatePath("/hub/decisions");
  return { error: null, ok: "Decision finalized. It stays private until the scheduled release." };
}

export async function changeDecisionAction(_prev: S, form: FormData): Promise<S> {
  const viewer = await requireStaff({ roles: ["president"] });
  const p = z.object({
    decision_id: z.uuid(), application_id: z.uuid(), track_id: z.uuid().optional().or(z.literal("")),
    outcome: z.enum(["accept", "waitlist", "decline"]),
    rationale: z.string().trim().min(20, "Write a rationale of at least 20 characters.").max(4000),
    reason: z.string().trim().min(15, "Explain why the decision is changing (at least 15 characters).").max(1000),
  }).safeParse(Object.fromEntries(form));
  if (!p.success) return { error: p.error.issues[0]!.message };
  if (p.data.outcome === "accept" && !p.data.track_id) return { error: "Choose the department." };
  try {
    await withStaff(viewer.userId, (tx) =>
      tx`select hub.change_decision(${p.data.decision_id}, ${p.data.outcome}, ${p.data.track_id || null}, ${p.data.rationale}, ${p.data.reason}, null)`);
  } catch (e) {
    return { error: staffError(e) };
  }
  revalidatePath(`/hub/deliberation/${p.data.application_id}`);
  return { error: null, ok: "Decision changed. The previous version is kept in the history." };
}

export async function scheduleReleaseAction(_prev: S, form: FormData): Promise<S> {
  const viewer = await requireStaff({ roles: ["president"] });
  const p = z.object({ cycle_id: z.uuid(), at: z.string().min(10, "Choose a release time.") }).safeParse(Object.fromEntries(form));
  if (!p.success) return { error: p.error.issues[0]!.message };
  try {
    await withStaff(viewer.userId, async (tx) => {
      const [c] = await tx<{ tz: string }[]>`select timezone as tz from hub.chapters where id = hub.chapter()`;
      const at = zonedLocalToUtc(p.data.at, c!.tz);
      if (at.getTime() < Date.now() - 60_000) throw new Error("validation: release time must be in the future");
      await tx`select hub.schedule_release(${p.data.cycle_id}, ${at})`;
    });
  } catch (e) {
    const m = (e as Error).message;
    return { error: m.includes("future") ? "Choose a release time in the future." : staffError(e) };
  }
  revalidatePath("/hub/decisions");
  return { error: null, ok: "Release scheduled. Applicants will see their decisions at that time." };
}

export async function releaseNowAction(_prev: S, form: FormData): Promise<S> {
  const viewer = await requireStaff({ roles: ["president"] });
  const id = z.uuid().safeParse(form.get("batch_id"));
  if (!id.success) return { error: "Invalid release." };
  try {
    await withStaff(viewer.userId, (tx) => tx`select hub.release_due_batches(${id.data})`);
  } catch (e) {
    return { error: staffError(e) };
  }
  revalidatePath("/hub/decisions");
  return { error: null, ok: "Decisions released. Applicants are being notified." };
}
