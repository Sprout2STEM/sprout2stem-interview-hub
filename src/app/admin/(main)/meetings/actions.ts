"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/admin/auth";
import { formatSlotDay, formatSlotTime } from "@/lib/booking/time";
import { defaultChapterId, withApplicant } from "@/lib/db/context";
import { sendQueuedSoon } from "@/lib/email/notify-team";
import { enqueueEmail } from "@/lib/email/queue";
import { meetingInvite } from "@/lib/email/templates";
import { meetingUrl } from "@/lib/meetings/links";
import { meetingSlug, randomSuffix } from "@/lib/meetings/slug";

export interface NewMeetingState { error: string | null; made?: string }

const isUuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const field = (fd: FormData, k: string) => (typeof fd.get(k) === "string" ? (fd.get(k) as string).trim() : "");

function reason(e: unknown): string {
  const m = (e as Error).message ?? "";
  const text = m.match(/^(?:validation|conflict|ended): (.+)$/)?.[1];
  return text ? text.charAt(0).toUpperCase() + text.slice(1) + "." : "Something went wrong. Please try again.";
}

/** "New meeting": a name, an optional date and time (the chapter's time zone) and agenda → a link. */
export async function createMeetingAction(_prev: NewMeetingState, fd: FormData): Promise<NewMeetingState> {
  const session = await requireAdmin();
  const name = field(fd, "name");
  const date = field(fd, "date");
  const time = field(fd, "time");
  const agenda = field(fd, "agenda");
  if (!name) return { error: "Give the meeting a name." };
  if (name.length > 80) return { error: "Keep the name to 80 characters." };
  if (agenda.length > 500) return { error: "Keep the agenda to 500 characters." };
  if (!!time !== !!date) return { error: "Choose both a date and a time, or leave both empty." };
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) return { error: "Choose a date." };
  if (time && !/^\d{2}:\d{2}$/.test(time)) return { error: "Choose a time." };
  try {
    const slug = meetingSlug(name, randomSuffix());
    await withApplicant(null, async (tx) => {
      // The date and time are in the chapter's own time zone (as interview times are).
      const [at] = date
        ? await tx<{ at: Date }[]>`select ((${date}::date + ${time}::time) at time zone c.timezone) as at from hub.chapters c where c.id = hub.chapter()`
        : [{ at: null }];
      await tx`select hub.admin_create_meeting(${session}, ${randomUUID()}, ${slug}, ${name}, ${agenda || null}, ${at?.at ?? null})`;
    });
    revalidatePath("/admin/meetings");
    return { error: null, made: slug };
  } catch (e) {
    return { error: reason(e) };
  }
}

export async function endMeetingAction(fd: FormData): Promise<void> {
  const session = await requireAdmin();
  const id = fd.get("meeting");
  if (isUuid(id)) await withApplicant(null, (tx) => tx`select hub.admin_end_call(${session}, ${id})`);
  revalidatePath("/admin/meetings");
}

export async function deleteMeetingAction(fd: FormData): Promise<void> {
  const session = await requireAdmin();
  const id = fd.get("meeting");
  if (isUuid(id)) await withApplicant(null, (tx) => tx`select hub.admin_delete_meeting(${session}, ${id})`);
  revalidatePath("/admin/meetings");
}

/** "Email it": sends the meeting's link from the Sprout2STEM Gmail (to one address, at most once a minute each). */
export async function emailMeetingAction(meetingId: string, to: string): Promise<{ ok: boolean; error?: string }> {
  const session = await requireAdmin();
  const address = typeof to === "string" ? to.trim().toLowerCase() : "";
  if (!isUuid(meetingId)) return { ok: false, error: "Not found." };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address) || address.length > 254) return { ok: false, error: "Enter an email address." };
  const rows = await withApplicant(null, (tx) => tx<{ id: string; slug: string; title: string; agenda: string | null; starts_at: Date | null; status: string }[]>`
    select id, slug, title, agenda, starts_at, status from hub.admin_meetings(${session})`);
  const m = rows.find((r) => r.id === meetingId);
  if (!m) return { ok: false, error: "Not found." };
  if (m.status !== "open") return { ok: false, error: "This meeting has ended." };
  const [c] = await withApplicant(null, (tx) => tx<{ timezone: string }[]>`select timezone from hub.chapters where id = hub.chapter()`);
  const when = m.starts_at ? `${formatSlotDay(m.starts_at, c!.timezone)} at ${formatSlotTime(m.starts_at, c!.timezone)}` : null;
  const rendered = meetingInvite({ title: m.title, url: meetingUrl(m.slug), when, agenda: m.agenda });
  await withApplicant(null, (tx) => enqueueEmail(tx, {
    to: address, userId: null, template: "meeting.invite", rendered, priority: 1,
    key: `meeting_invite:${meetingId}:${address}:${Math.floor(Date.now() / 60_000)}`,
  }));
  sendQueuedSoon(await defaultChapterId());
  return { ok: true };
}
