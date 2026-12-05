"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { displayName, friendlyDbError, getLatestApplication, getProfile } from "@/lib/applicant/data";
import { requireApplicant } from "@/lib/auth/viewer";
import { config } from "@/lib/config";
import { withApplicant } from "@/lib/db/context";
import { enqueueEmail } from "@/lib/email/queue";
import { interviewBooked } from "@/lib/email/templates";
import { formatDateTime } from "@/lib/format";

export interface BookState {
  error: string | null;
  ok?: string | null;
}

const slotSchema = z.object({ slot_id: z.uuid({ error: "Choose a time." }) });

async function confirmEmail(tx: Parameters<Parameters<typeof withApplicant>[1]>[0], userId: string, interviewId: string) {
  const profile = (await getProfile(tx, userId))!;
  const [iv] = await tx<{ starts_at: Date; mode: string; tz: string }[]>`
    select i.starts_at, i.mode, c.timezone as tz from hub.interviews i join hub.chapters c on c.id = i.chapter_id where i.id = ${interviewId}`;
  await enqueueEmail(tx, {
    to: profile.contact_email, userId, template: "interview.booked",
    rendered: interviewBooked(displayName(profile), formatDateTime(iv!.starts_at, iv!.tz), iv!.mode === "online" ? "online" : "in person", `${config().APP_BASE_URL}/portal/interview`),
    priority: 1, key: `booked:${interviewId}`,
  });
}

export async function bookAction(_prev: BookState, form: FormData): Promise<BookState> {
  const viewer = await requireApplicant();
  const p = slotSchema.safeParse(Object.fromEntries(form));
  if (!p.success) return { error: p.error.issues[0]!.message };
  try {
    await withApplicant(viewer.userId, async (tx) => {
      const app = await getLatestApplication(tx, viewer.userId);
      if (!app) throw new Error("not_found");
      const [row] = await tx<{ id: string }[]>`select hub.book_interview(${p.data.slot_id}, ${app.id}) as id`;
      await confirmEmail(tx, viewer.userId, row!.id);
    });
  } catch (e) {
    return { error: friendlyDbError((e as Error).message) };
  }
  revalidatePath("/portal/interview");
  revalidatePath("/portal");
  return { error: null, ok: "Your interview is booked. We've emailed you the details." };
}

export async function rescheduleAction(_prev: BookState, form: FormData): Promise<BookState> {
  const viewer = await requireApplicant();
  const p = z.object({ slot_id: z.uuid({ error: "Choose a new time." }), interview_id: z.uuid() }).safeParse(Object.fromEntries(form));
  if (!p.success) return { error: p.error.issues[0]!.message };
  try {
    await withApplicant(viewer.userId, async (tx) => {
      const [row] = await tx<{ id: string }[]>`select hub.reschedule_interview(${p.data.interview_id}, ${p.data.slot_id}) as id`;
      await confirmEmail(tx, viewer.userId, row!.id);
    });
  } catch (e) {
    return { error: friendlyDbError((e as Error).message) };
  }
  revalidatePath("/portal/interview");
  return { error: null, ok: "Your interview has moved. We've emailed the new time." };
}

export async function cancelAction(_prev: BookState, form: FormData): Promise<BookState> {
  const viewer = await requireApplicant();
  const p = z.object({ interview_id: z.uuid() }).safeParse(Object.fromEntries(form));
  if (!p.success || form.get("confirm") !== "on") return { error: "Tick the box to confirm you want to cancel." };
  try {
    await withApplicant(viewer.userId, (tx) => tx`select hub.cancel_interview(${p.data.interview_id}, 'Cancelled by applicant')`);
  } catch (e) {
    return { error: friendlyDbError((e as Error).message) };
  }
  revalidatePath("/portal/interview");
  return { error: null, ok: "Your interview was cancelled. You can choose a new time below." };
}

export async function recordDeviceCheck(result: { camera: boolean; mic: boolean; speaker: boolean; network: boolean; browser: string; platform: string }): Promise<void> {
  const viewer = await requireApplicant();
  const r = z.object({ camera: z.boolean(), mic: z.boolean(), speaker: z.boolean(), network: z.boolean(), browser: z.string().max(100), platform: z.string().max(100) }).parse(result);
  await withApplicant(viewer.userId, (tx) =>
    tx`insert into hub.device_checks (chapter_id, user_id, browser, platform, camera_ok, mic_ok, speaker_ok, network_ok)
       values (hub.chapter(), ${viewer.userId}, ${r.browser}, ${r.platform}, ${r.camera}, ${r.mic}, ${r.speaker}, ${r.network})`);
}
