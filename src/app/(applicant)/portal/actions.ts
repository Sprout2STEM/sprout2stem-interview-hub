"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { displayName, friendlyDbError, getProfile, saveChoices } from "@/lib/applicant/data";
import { sendGuardianRequest } from "@/lib/applicant/guardian";
import { requireApplicant } from "@/lib/auth/viewer";
import { config } from "@/lib/config";
import { defaultChapterId, withApplicant, withJobs } from "@/lib/db/context";
import { sendQueuedSoon } from "@/lib/email/notify-team";
import { enqueueEmail } from "@/lib/email/queue";
import { applicationSubmitted } from "@/lib/email/templates";
import { getPublicData, openCycle } from "@/lib/public";

export interface ActionState {
  error: string | null;
  ok?: string | null;
}

export async function startApplication(): Promise<void> {
  const viewer = await requireApplicant();
  const { cycles } = await getPublicData();
  const cycle = openCycle(cycles);
  if (!cycle) redirect("/portal?closed=1");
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
      const [cycle] = await tx<{ name: string }[]>`select c.name from hub.cycles c join hub.applications a on a.cycle_id = c.id where a.id = ${applicationId}`;
      return { firstSubmit: before?.status === "draft", profile: profile!, cycleName: cycle?.name ?? "Sprout2STEM recruitment" };
    });
    if (info.firstSubmit) {
      const chapterId = await defaultChapterId();
      await withJobs(chapterId, (tx) =>
        enqueueEmail(tx, {
          to: info.profile.contact_email,
          userId: viewer.userId,
          template: "application.submitted",
          rendered: applicationSubmitted(displayName(info.profile), info.cycleName, `${config().APP_BASE_URL}/portal`),
          priority: 1,
          key: `application-submitted:${applicationId}`,
        }),
      );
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
