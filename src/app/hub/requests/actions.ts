"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireStaff } from "@/lib/auth/viewer";
import { config } from "@/lib/config";
import { withStaff } from "@/lib/db/context";
import { sendQueuedSoon } from "@/lib/email/notify-team";
import { enqueueEmail } from "@/lib/email/queue";
import { interviewRequestDeclined, invitedToInterview } from "@/lib/email/templates";
import { staffError } from "@/lib/staff/errors";

export interface S { error: string | null; ok?: string | null }

/** Approve: the applicant is invited and emailed to choose a time. Decline: they're told, with the optional note. */
export async function decideRequestAction(_prev: S, form: FormData): Promise<S> {
  const viewer = await requireStaff({ roles: ["president", "coordinator", "department_lead"] });
  const p = z.object({ id: z.uuid(), decision: z.enum(["approve", "decline"]), note: z.string().trim().max(1000).optional() }).safeParse(Object.fromEntries(form));
  if (!p.success) return { error: "Invalid request." };
  const approve = p.data.decision === "approve";
  try {
    const chapterId = await withStaff(viewer.userId, async (tx) => {
      await tx`select hub.decide_interview_request(${p.data.id}, ${approve}, ${p.data.note ?? ""})`;
      const [a] = await tx<{ chapter_id: string; user_id: string; email: string; name: string; application_id: string }[]>`
        select r.chapter_id, p.user_id, p.contact_email as email, coalesce(p.preferred_name, p.first_name) as name, r.application_id
        from hub.interview_requests r join hub.applications a on a.id = r.application_id join hub.applicant_profiles p on p.user_id = a.applicant_user_id
        where r.id = ${p.data.id}`;
      if (a) {
        const base = config().APP_BASE_URL;
        await enqueueEmail(tx, approve
          ? { to: a.email, userId: a.user_id, template: "interview.invited", rendered: invitedToInterview(a.name, `${base}/portal/interview`), priority: 1, key: `invited:${a.application_id}` }
          : { to: a.email, userId: a.user_id, template: "interview.request_declined", rendered: interviewRequestDeclined(a.name, p.data.note || null, `${base}/portal`), priority: 1, key: `request-declined:${p.data.id}` });
      }
      return a?.chapter_id;
    });
    if (chapterId) sendQueuedSoon(chapterId);
  } catch (e) {
    return { error: staffError(e) };
  }
  revalidatePath("/hub/requests");
  revalidatePath("/hub");
  // The answered card leaves the "waiting" list, so confirm at the top of the page.
  redirect(`/hub/requests?done=${approve ? "approved" : "declined"}`);
}
