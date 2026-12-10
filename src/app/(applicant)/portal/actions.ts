"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { displayName, friendlyDbError, getProfile, saveChoices } from "@/lib/applicant/data";
import { sendGuardianRequest } from "@/lib/applicant/guardian";
import { requireApplicant } from "@/lib/auth/viewer";
import { config } from "@/lib/config";
import { defaultChapterId, withApplicant, withJobs } from "@/lib/db/context";
import { notificationEmails, sendQueuedSoon } from "@/lib/email/notify-team";
import { enqueueEmail } from "@/lib/email/queue";
import { applicationSubmitted, applicationSubmittedToTeam } from "@/lib/email/templates";
import { applicantId } from "@/lib/applicant-id";
import { formatDateTime } from "@/lib/format";
import { getPublicData, openCycle } from "@/lib/public";

export interface ActionState {
  error: string | null;
  ok?: string | null;
}

export async function startApplication(): Promise<void> {
  const viewer = await requireApplicant();
  const { cycles, invitesRequired } = await getPublicData();
  const cycle = openCycle(cycles);
  if (!cycle) redirect("/portal?closed=1");
  if (invitesRequired) redirect("/apply");
  await withApplicant(viewer.userId, async (tx) => {
    const [form] = await tx<{ id: string }[]>`select id from hub.form_versions where cycle_id = ${cycle.id} and status = 'published'`;
    if (!form) throw new Error("No published application form for this cycle.");
    await tx`insert into hub.applications (chapter_id, cycle_id, applicant_user_id, form_version_id)
             values (hub.chapter(), ${cycle.id}, ${viewer.userId}, ${form.id})
             on conflict (cycle_id, applicant_user_id) do nothing`;
    await tx`select hub.audit('application.started', 'cycle', ${cycle.id})`;
  });
  redirect("/portal/application");
}

export async function saveChoicesAction(applicationId: string, trackIds: string[]): Promise<ActionState> {
  const viewer = await requireApplicant();
  const res = await saveChoices(viewer.userId, applicationId, trackIds);
  revalidatePath("/portal/application");
  return res.ok ? { error: null, ok: "Saved" } : { error: res.error };
}

export async function submitApplicationAction(applicationId: string): Promise<ActionState> {
  const viewer = await requireApplicant();
  try {
    const info = await withApplicant(viewer.userId, async (tx) => {
      const [before] = await tx<{ status: string }[]>`select status from hub.applications where id = ${applicationId}`;
      await tx`select hub.submit_application(${applicationId})`;
      const profile = await getProfile(tx, viewer.userId);
      const [cycle] = await tx<{ name: string; applicant_number: string | null; submitted_at: Date | null }[]>`
        select c.name, a.applicant_number::text, a.submitted_at from hub.cycles c join hub.applications a on a.cycle_id = c.id where a.id = ${applicationId}`;
      const departments = (await tx<{ name: string }[]>`
        select d.name from hub.application_choices c join hub.tracks t on t.id = c.track_id join hub.departments d on d.id = t.department_id
        where c.application_id = ${applicationId} order by c.rank nulls last, d.name`).map((r) => r.name);
      return {
        firstSubmit: before?.status === "draft", profile: profile!, cycleName: cycle?.name ?? "Sprout2STEM recruitment",
        applicantNumber: cycle?.applicant_number ?? null, submittedAt: cycle?.submitted_at ?? new Date(), departments,
      };
    });
    if (info.firstSubmit) {
      const chapterId = await defaultChapterId();
      const base = config().APP_BASE_URL;
      await withJobs(chapterId, async (tx) => {
        await enqueueEmail(tx, {
          to: info.profile.contact_email,
          userId: viewer.userId,
          template: "application.submitted",
          rendered: applicationSubmitted(displayName(info.profile), info.cycleName, `${base}/portal`),
          priority: 1,
          key: `application-submitted:${applicationId}`,
        });
        // The team (Organization → Privacy and launch → Notifications) hears about every new application.
        const toTeam = applicationSubmittedToTeam({
          name: `${displayName(info.profile)} ${info.profile.last_name}`, applicantId: applicantId(info.applicantNumber),
          grade: info.profile.grade_level, email: info.profile.contact_email, ageGroup: info.profile.age_group,
          departments: info.departments, submitted: formatDateTime(info.submittedAt), url: `${base}/hub/applicants/${applicationId}`,
        });
        for (const to of await notificationEmails(tx)) {
          await enqueueEmail(tx, { to, userId: null, template: "application.submitted_team", rendered: toTeam, priority: 1, key: `application-submitted-team:${applicationId}:${to}` });
        }
      });
      sendQueuedSoon(chapterId);
    }
  } catch (e) {
    return { error: friendlyDbError((e as Error).message) };
  }
  revalidatePath("/portal");
  revalidatePath("/portal/application");
  return { error: null, ok: "Your application is submitted. Next, request an interview and tell us when you're free." };
}

export async function withdrawApplicationAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const viewer = await requireApplicant();
  const applicationId = String(form.get("application_id") ?? "");
  if (form.get("confirm") !== "withdraw") return { error: "Type withdraw to confirm." };
  try {
    await withApplicant(viewer.userId, (tx) => tx`select hub.withdraw_application(${applicationId}, ${String(form.get("reason") ?? "").slice(0, 1000)})`);
  } catch (e) {
    return { error: friendlyDbError((e as Error).message) };
  }
  revalidatePath("/portal");
  redirect("/portal?withdrawn=1");
}

export async function resendGuardianAction(): Promise<ActionState> {
  const viewer = await requireApplicant();
  const res = await sendGuardianRequest(viewer.userId);
  revalidatePath("/portal");
  return res.ok ? { error: null, ok: "We sent the email again." } : { error: res.error };
}

export async function markNotificationsRead(): Promise<void> {
  const viewer = await requireApplicant();
  await withApplicant(viewer.userId, (tx) => tx`update hub.notifications set read_at = now() where user_id = ${viewer.userId} and read_at is null`);
  revalidatePath("/portal/notifications");
}
