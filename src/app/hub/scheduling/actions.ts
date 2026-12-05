"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireStaff } from "@/lib/auth/viewer";
import { withStaff } from "@/lib/db/context";
import { zonedLocalToUtc } from "@/lib/format";
import { staffError } from "@/lib/staff/errors";

export interface S { error: string | null; ok?: string | null }

async function chapterTz(userId: string): Promise<string> {
  return withStaff(userId, async (tx) => (await tx<{ tz: string }[]>`select timezone as tz from hub.chapters where id = hub.chapter()`)[0]?.tz ?? "America/New_York");
}

export async function addAvailabilityAction(_prev: S, form: FormData): Promise<S> {
  const viewer = await requireStaff();
  const p = z.object({
    cycle_id: z.uuid(), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date."),
    start: z.string().regex(/^\d{2}:\d{2}$/, "Choose a start time."), end: z.string().regex(/^\d{2}:\d{2}$/, "Choose an end time."),
    mode: z.enum(["online", "in_person", "either"]), staff_member_id: z.uuid().optional().or(z.literal("")),
  }).safeParse(Object.fromEntries(form));
  if (!p.success) return { error: p.error.issues[0]!.message };
  const tz = await chapterTz(viewer.userId);
  const starts = zonedLocalToUtc(`${p.data.date}T${p.data.start}`, tz);
  const ends = zonedLocalToUtc(`${p.data.date}T${p.data.end}`, tz);
  if (ends <= starts) return { error: "The end time must be after the start time." };
  try {
    await withStaff(viewer.userId, (tx) =>
      tx`insert into hub.availability (chapter_id, cycle_id, staff_member_id, starts_at, ends_at, mode)
         values (hub.chapter(), ${p.data.cycle_id}, ${p.data.staff_member_id || viewer.staff.staffMemberId}, ${starts}, ${ends}, ${p.data.mode})`);
  } catch (e) {
    return { error: staffError(e) };
  }
  revalidatePath("/hub/scheduling");
  return { error: null, ok: "Availability added." };
}

export async function removeAvailabilityAction(_prev: S, form: FormData): Promise<S> {
  const viewer = await requireStaff();
  const id = z.uuid().safeParse(form.get("id"));
  if (!id.success) return { error: "Invalid entry." };
  await withStaff(viewer.userId, (tx) => tx`delete from hub.availability where id = ${id.data}`);
  revalidatePath("/hub/scheduling");
  return { error: null, ok: "Removed." };
}

export async function generateSlotsAction(_prev: S, form: FormData): Promise<S> {
  const viewer = await requireStaff({ roles: ["president", "coordinator", "department_lead"] });
  const p = z.object({
    track_id: z.uuid({ error: "Choose a department." }), from: z.string().min(10, "Choose a start."), to: z.string().min(10, "Choose an end."),
    mode: z.enum(["online", "in_person"]), location_id: z.uuid().optional().or(z.literal("")), buffer: z.coerce.number().int().min(0).max(60),
  }).safeParse(Object.fromEntries(form));
  if (!p.success) return { error: p.error.issues[0]!.message };
  const tz = await chapterTz(viewer.userId);
  try {
    const [r] = await withStaff(viewer.userId, (tx) =>
      tx<{ n: number }[]>`select hub.generate_slots(${p.data.track_id}, ${zonedLocalToUtc(p.data.from, tz)}, ${zonedLocalToUtc(p.data.to, tz)},
                                                  ${p.data.mode}, ${p.data.location_id || null}, ${p.data.buffer}) as n`);
    revalidatePath("/hub/scheduling");
    return r!.n > 0 ? { error: null, ok: `${r!.n} bookable ${r!.n === 1 ? "slot" : "slots"} created.` }
      : { error: "No slots were created. Slots need at least two eligible interviewers available for the whole interview, with no clash." };
  } catch (e) {
    return { error: staffError(e) };
  }
}

export async function cancelSlotAction(_prev: S, form: FormData): Promise<S> {
  const viewer = await requireStaff({ roles: ["president", "coordinator", "department_lead"] });
  const id = z.uuid().safeParse(form.get("id"));
  if (!id.success) return { error: "Invalid slot." };
  const rows = await withStaff(viewer.userId, (tx) => tx`update hub.interview_slots set status = 'cancelled' where id = ${id.data} and status = 'open' returning id`);
  revalidatePath("/hub/scheduling");
  return rows.length ? { error: null, ok: "Slot removed." } : { error: "Only open slots can be removed." };
}

export async function addLocationAction(_prev: S, form: FormData): Promise<S> {
  const viewer = await requireStaff({ roles: ["president", "coordinator"] });
  const p = z.object({ name: z.string().trim().min(2, "Enter a name.").max(120), details: z.string().trim().max(500).optional() }).safeParse(Object.fromEntries(form));
  if (!p.success) return { error: p.error.issues[0]!.message };
  try {
    await withStaff(viewer.userId, (tx) => tx`insert into hub.locations (chapter_id, name, details) values (hub.chapter(), ${p.data.name}, ${p.data.details ?? ""})`);
  } catch (e) {
    return { error: staffError(e) };
  }
  revalidatePath("/hub/scheduling");
  return { error: null, ok: "Location added." };
}
