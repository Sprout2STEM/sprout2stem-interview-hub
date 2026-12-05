"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireStaff } from "@/lib/auth/viewer";
import { config } from "@/lib/config";
import { encryptField } from "@/lib/crypto";
import { withStaff } from "@/lib/db/context";
import { enqueueEmail } from "@/lib/email/queue";
import { interviewCancelled } from "@/lib/email/templates";
import { staffError } from "@/lib/staff/errors";

export interface StaffState {
  error: string | null;
  ok?: string | null;
}

const uuid = z.uuid();

export async function startScorecard(interviewId: string): Promise<StaffState> {
  const viewer = await requireStaff();
  try {
    await withStaff(viewer.userId, (tx) => tx`select hub.start_scorecard(${uuid.parse(interviewId)})`);
  } catch (e) {
    return { error: staffError(e) };
  }
  revalidatePath(`/hub/interviews/${interviewId}`);
  return { error: null };
}

export async function saveScore(input: { scorecardId: string; criterionId: string; score: number | null; evidence: string }): Promise<StaffState> {
  const viewer = await requireStaff();
  const p = z.object({ scorecardId: uuid, criterionId: uuid, score: z.number().int().min(1).max(4).nullable(), evidence: z.string().max(4000) }).safeParse(input);
  if (!p.success) return { error: "Invalid score." };
  try {
    const rows = await withStaff(viewer.userId, (tx) =>
      tx`update hub.criterion_scores set score = ${p.data.score}, evidence = ${p.data.evidence}
         where scorecard_id = ${p.data.scorecardId} and criterion_id = ${p.data.criterionId} returning id`);
    if (rows.length === 0) return { error: "This scorecard can't be edited. Submitted scorecards change only through an amendment." };
  } catch (e) {
    return { error: staffError(e) };
  }
  return { error: null, ok: "Saved" };
}

export async function saveRecommendation(input: { scorecardId: string; recommendation: string | null; summary: string }): Promise<StaffState> {
  const viewer = await requireStaff();
  const p = z.object({ scorecardId: uuid, recommendation: z.enum(["strong_yes", "yes", "no", "strong_no"]).nullable(), summary: z.string().max(4000) }).safeParse(input);
  if (!p.success) return { error: "Invalid recommendation." };
  try {
    const rows = await withStaff(viewer.userId, (tx) =>
      tx`update hub.scorecards set recommendation = ${p.data.recommendation}, summary = ${p.data.summary} where id = ${p.data.scorecardId} returning id`);
    if (rows.length === 0) return { error: "This scorecard can't be edited." };
  } catch (e) {
    return { error: staffError(e) };
  }
  return { error: null, ok: "Saved" };
}

export async function submitScorecard(scorecardId: string, interviewId: string): Promise<StaffState> {
  const viewer = await requireStaff();
  try {
    await withStaff(viewer.userId, (tx) => tx`select hub.submit_scorecard(${uuid.parse(scorecardId)})`);
  } catch (e) {
    return { error: staffError(e) };
  }
  revalidatePath(`/hub/interviews/${interviewId}`);
  return { error: null, ok: "Scorecard submitted. You can now see your panel's submitted scorecards." };
}

export async function amendScoreAction(_prev: StaffState, form: FormData): Promise<StaffState> {
  const viewer = await requireStaff();
  const p = z.object({
    scorecard_id: uuid, interview_id: uuid, criterion_id: uuid,
    score: z.coerce.number().int().min(1).max(4), evidence: z.string().trim().min(20, "Evidence needs at least 20 characters.").max(4000),
    reason: z.string().trim().min(10, "Explain the correction in at least 10 characters.").max(500),
  }).safeParse(Object.fromEntries(form));
  if (!p.success) return { error: p.error.issues[0]!.message };
  const d = p.data;
  try {
    await withStaff(viewer.userId, (tx) =>
      tx`select hub.amend_scorecard(${d.scorecard_id}, ${tx.json({ scores: [{ criterion_id: d.criterion_id, score: d.score, evidence: d.evidence }] })}, ${d.reason})`);
  } catch (e) {
    return { error: staffError(e) };
  }
  revalidatePath(`/hub/interviews/${d.interview_id}`);
  return { error: null, ok: "Amendment recorded. The original score is kept in the history." };
}

export async function saveNote(input: { interviewId: string; visibility: "private" | "panel"; body: string }): Promise<StaffState> {
  const viewer = await requireStaff();
  const p = z.object({ interviewId: uuid, visibility: z.enum(["private", "panel"]), body: z.string().max(10000) }).safeParse(input);
  if (!p.success) return { error: "Invalid note." };
  try {
    await withStaff(viewer.userId, (tx) =>
      tx`insert into hub.interview_notes (chapter_id, interview_id, author_staff_id, visibility, body)
         values (hub.chapter(), ${p.data.interviewId}, hub.my_staff_id(), ${p.data.visibility}, ${p.data.body})
         on conflict (interview_id, author_staff_id, visibility) do update set body = excluded.body`);
  } catch (e) {
    return { error: staffError(e) };
  }
  return { error: null, ok: "Saved" };
}

export async function roomAction(interviewId: string, action: "enter" | "admit" | "deny" | "leave" | "complete"): Promise<StaffState> {
  const viewer = await requireStaff();
  const id = uuid.parse(interviewId);
  try {
    await withStaff(viewer.userId, async (tx) => {
      if (action === "enter") await tx`select hub.enter_room(${id})`;
      if (action === "admit") await tx`select hub.admit_applicant(${id})`;
      if (action === "deny") await tx`select hub.deny_applicant(${id})`;
      if (action === "leave") await tx`select hub.leave_room(${id})`;
      if (action === "complete") await tx`select hub.complete_interview(${id})`;
    });
  } catch (e) {
    return { error: staffError(e) };
  }
  revalidatePath(`/hub/interviews/${id}`);
  return { error: null, ok: { enter: "You're in the room.", admit: "Applicant admitted. They can now see the meeting link.", deny: "Applicant removed from the waiting room.", leave: "You left the room.", complete: "Interview marked complete." }[action] };
}

export async function overrideAdmissionAction(_prev: StaffState, form: FormData): Promise<StaffState> {
  const viewer = await requireStaff({ roles: ["super_admin", "president", "coordinator"] });
  const p = z.object({ interview_id: uuid, reason: z.string().trim().min(15, "Write a reason of at least 15 characters.").max(500) }).safeParse(Object.fromEntries(form));
  if (!p.success) return { error: p.error.issues[0]!.message };
  try {
    await withStaff(viewer.userId, (tx) => tx`select hub.override_admission(${p.data.interview_id}, ${p.data.reason})`);
  } catch (e) {
    return { error: staffError(e) };
  }
  revalidatePath(`/hub/interviews/${p.data.interview_id}`);
  return { error: null, ok: "Override recorded and the President notified." };
}

export async function attendanceAction(_prev: StaffState, form: FormData): Promise<StaffState> {
  const viewer = await requireStaff();
  const p = z.object({ interview_id: uuid, subject: z.enum(["applicant", "interviewer"]), event: z.enum(["checked_in", "no_show"]) }).safeParse(Object.fromEntries(form));
  if (!p.success) return { error: "Invalid attendance entry." };
  try {
    await withStaff(viewer.userId, (tx) => tx`select hub.record_attendance(${p.data.interview_id}, ${p.data.subject}, ${p.data.event})`);
  } catch (e) {
    return { error: staffError(e) };
  }
  revalidatePath(`/hub/interviews/${p.data.interview_id}`);
  return { error: null, ok: "Recorded." };
}

export async function setMeetingLinkAction(_prev: StaffState, form: FormData): Promise<StaffState> {
  const viewer = await requireStaff();
  const p = z.object({
    interview_id: uuid,
    url: z.url({ error: "Paste the full Google Meet link." }).refine((u) => /^https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}(\?.*)?$/.test(u), "Use a Google Meet link like https://meet.google.com/abc-defg-hij"),
  }).safeParse(Object.fromEntries(form));
  if (!p.success) return { error: p.error.issues[0]!.message };
  try {
    await withStaff(viewer.userId, (tx) => tx`select hub.set_meeting_link(${p.data.interview_id}, ${encryptField(p.data.url)})`);
  } catch (e) {
    return { error: staffError(e) };
  }
  revalidatePath(`/hub/interviews/${p.data.interview_id}`);
  return { error: null, ok: "Meeting link saved. Applicants see it only after they're admitted." };
}

export async function cancelInterviewAction(_prev: StaffState, form: FormData): Promise<StaffState> {
  const viewer = await requireStaff({ roles: ["president", "coordinator", "department_lead"] });
  const p = z.object({ interview_id: uuid, reason: z.string().trim().min(5, "Give a short reason.").max(500) }).safeParse(Object.fromEntries(form));
  if (!p.success) return { error: p.error.issues[0]!.message };
  try {
    await withStaff(viewer.userId, async (tx) => {
      await tx`select hub.cancel_interview(${p.data.interview_id}, ${p.data.reason})`;
      const [a] = await tx<{ email: string; name: string; user_id: string }[]>`
        select p.contact_email as email, coalesce(p.preferred_name, p.first_name) as name, p.user_id
        from hub.interviews i join hub.applications a on a.id = i.application_id join hub.applicant_profiles p on p.user_id = a.applicant_user_id
        where i.id = ${p.data.interview_id}`;
      if (a) await enqueueEmail(tx, { to: a.email, userId: a.user_id, template: "interview.cancelled", rendered: interviewCancelled(a.name, `${config().APP_BASE_URL}/portal/interview`), priority: 1, key: `cancelled:${p.data.interview_id}` });
    });
  } catch (e) {
    return { error: staffError(e) };
  }
  revalidatePath(`/hub/interviews/${p.data.interview_id}`);
  return { error: null, ok: "Interview cancelled and the applicant notified." };
}
