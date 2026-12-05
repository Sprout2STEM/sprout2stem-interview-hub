"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireStaff } from "@/lib/auth/viewer";
import { config } from "@/lib/config";
import { withStaff } from "@/lib/db/context";
import { enqueueEmail } from "@/lib/email/queue";
import { invitedToInterview } from "@/lib/email/templates";
import { staffError } from "@/lib/staff/errors";

export interface StaffActionState {
  error: string | null;
  ok?: string | null;
}

export async function setStageAction(_prev: StaffActionState, form: FormData): Promise<StaffActionState> {
  const viewer = await requireStaff();
  const parsed = z.object({
    application_id: z.uuid(),
    stage: z.enum(["new", "screening", "screened_out", "interview", "deliberation"]),
    reason: z.string().trim().max(500).optional(),
  }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: "Choose a stage." };
  const { application_id, stage, reason } = parsed.data;
  try {
    await withStaff(viewer.userId, async (tx) => {
      await tx`select hub.set_stage(${application_id}, ${stage}, ${reason ?? null})`;
      if (stage === "interview") {
        const [p] = await tx<{ email: string; name: string; user_id: string }[]>`
          select p.contact_email as email, coalesce(p.preferred_name, p.first_name) as name, p.user_id
          from hub.applications a join hub.applicant_profiles p on p.user_id = a.applicant_user_id where a.id = ${application_id}`;
        if (p) {
          await enqueueEmail(tx, { to: p.email, userId: p.user_id, template: "interview.invited", rendered: invitedToInterview(p.name, `${config().APP_BASE_URL}/portal/interview`), priority: 1, key: `invited:${application_id}` });
        }
      }
    });
  } catch (e) {
    return { error: staffError(e) };
  }
  revalidatePath(`/hub/applicants/${application_id}`);
  return { error: null, ok: "Stage updated." };
}

export async function addReviewAction(_prev: StaffActionState, form: FormData): Promise<StaffActionState> {
  const viewer = await requireStaff();
  const parsed = z.object({
    application_id: z.uuid(),
    track_id: z.uuid(),
    recommendation: z.enum(["advance", "hold", "decline"], { error: "Choose a recommendation." }),
    note: z.string().trim().min(10, "Write at least a sentence explaining your recommendation.").max(2000),
  }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0]!.message };
  const d = parsed.data;
  try {
    await withStaff(viewer.userId, async (tx) => {
      await tx`insert into hub.application_reviews (chapter_id, application_id, track_id, reviewer_staff_id, recommendation, note)
               values (hub.chapter(), ${d.application_id}, ${d.track_id}, hub.my_staff_id(), ${d.recommendation}, ${d.note})`;
      await tx`select hub.audit('application.reviewed', 'application', ${d.application_id}, ${tx.json({ recommendation: d.recommendation })})`;
    });
  } catch (e) {
    return { error: staffError(e) };
  }
  revalidatePath(`/hub/applicants/${d.application_id}`);
  return { error: null, ok: "Review saved." };
}

export async function declareConflictAction(_prev: StaffActionState, form: FormData): Promise<StaffActionState> {
  const viewer = await requireStaff();
  const parsed = z.object({
    application_id: z.uuid(),
    category: z.enum(["family", "close_friend", "other"], { error: "Choose how you know the applicant." }),
    note: z.string().trim().max(500).optional(),
  }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0]!.message };
  const d = parsed.data;
  try {
    await withStaff(viewer.userId, async (tx) => {
      await tx`insert into hub.conflict_declarations (chapter_id, staff_member_id, application_id, category, note)
               values (hub.chapter(), hub.my_staff_id(), ${d.application_id}, ${d.category}, ${d.note ?? null})
               on conflict (staff_member_id, application_id) do nothing`;
      await tx`select hub.audit('conflict.declared', 'application', ${d.application_id})`;
      await tx`select hub.notify_role('coordinator', 'conflict.declared', 'A conflict of interest was declared', 'Check whether any interview panels need to change.', '/hub/scheduling')`;
    });
  } catch (e) {
    return { error: staffError(e) };
  }
  revalidatePath(`/hub/applicants/${d.application_id}`);
  return { error: null, ok: "Conflict recorded. You will no longer see this applicant's evaluation." };
}
