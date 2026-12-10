"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { requireStaff } from "@/lib/auth/viewer";
import { config } from "@/lib/config";
import { withStaff } from "@/lib/db/context";
import { sendQueuedSoon } from "@/lib/email/notify-team";
import { enqueueEmail } from "@/lib/email/queue";
import { meetingStarting } from "@/lib/email/templates";
import { staffError } from "@/lib/staff/errors";

export interface S { error: string | null; ok?: string | null }

/**
 * Starts an interview meeting with an applicant now, with you as the interviewer (hub.start_meeting),
 * emails them a link to join, and opens the meeting room.
 */
export async function startMeetingAction(_prev: S, form: FormData): Promise<S> {
  const viewer = await requireStaff({ roles: ["president", "coordinator"] });
  const app = z.uuid().safeParse(form.get("application_id"));
  if (!app.success) return { error: "Choose an applicant." };
  let interviewId: string;
  try {
    const r = await withStaff(viewer.userId, async (tx) => {
      const [m] = await tx<{ id: string }[]>`select hub.start_meeting(${app.data}) as id`;
      const [a] = await tx<{ chapter_id: string; user_id: string; email: string; name: string }[]>`
        select a.chapter_id, p.user_id, p.contact_email as email, coalesce(p.preferred_name, p.first_name) as name
        from hub.applications a join hub.applicant_profiles p on p.user_id = a.applicant_user_id where a.id = ${app.data}`;
      if (a) {
        await enqueueEmail(tx, {
          to: a.email, userId: a.user_id, template: "interview.meeting",
          rendered: meetingStarting(a.name, `${config().APP_BASE_URL}/portal/interview`),
          priority: 1, key: `meeting-started:${m!.id}`,
        });
      }
      return { id: m!.id, chapterId: a?.chapter_id };
    });
    interviewId = r.id;
    if (r.chapterId) sendQueuedSoon(r.chapterId);
  } catch (e) {
    return { error: staffError(e) };
  }
  redirect(`/hub/interviews/${interviewId}?started=1`);
}
