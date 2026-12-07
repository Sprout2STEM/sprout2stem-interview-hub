"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireStaff } from "@/lib/auth/viewer";
import { withStaff } from "@/lib/db/context";
import { zonedLocalToUtc } from "@/lib/format";
import { staffError } from "@/lib/staff/errors";
import { daysBetween } from "@/lib/staff/schedule-days";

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

/**
 * Creates bookable slots for one department or all of them, on each day from the first to the last
 * day, between the same start and end time each day (never overnight). Ticking "Add me" first adds
 * the person's own availability for those hours, so one admin can schedule alone. A slot offered in
 * several departments at the same time disappears from the others once one is booked, because the
 * interviewer is then busy (hub.pick_panel).
 */
export async function generateSlotsAction(_prev: S, form: FormData): Promise<S> {
  const viewer = await requireStaff({ roles: ["president", "coordinator", "department_lead"] });
  const p = z.object({
    track_id: z.union([z.literal("all"), z.uuid()], { error: "Choose a department." }),
    first_day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose the first day."),
    last_day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("")),
    start: z.string().regex(/^\d{2}:\d{2}/, "Choose a start time."), end: z.string().regex(/^\d{2}:\d{2}/, "Choose an end time."),
    mode: z.enum(["online", "in_person"]), location_id: z.uuid().optional().or(z.literal("")), buffer: z.coerce.number().int().min(0).max(60),
    add_me: z.literal("on").optional(),
  }).safeParse(Object.fromEntries(form));
  if (!p.success) return { error: p.error.issues[0]!.message };
  const d = p.data;
  if (d.end.slice(0, 5) <= d.start.slice(0, 5)) return { error: "The end time must be after the start time (slots stay within one day)." };
  const days = daysBetween(d.first_day, d.last_day || d.first_day);
  if (!days) return { error: "The last day must be on or after the first day, and at most 31 days later." };
  const tz = await chapterTz(viewer.userId);
  const windows = days.map((day) => ({ from: zonedLocalToUtc(`${day}T${d.start.slice(0, 5)}`, tz), to: zonedLocalToUtc(`${day}T${d.end.slice(0, 5)}`, tz) }));
  try {
    const result = await withStaff(viewer.userId, async (tx) => {
      const tracks = await tx<{ id: string; cycle_id: string; department_id: string; department: string; need: number; minutes: number }[]>`
        select t.id, t.cycle_id, t.department_id, d.name as department, c.min_interviewers as need, c.interview_minutes as minutes
        from hub.tracks t join hub.departments d on d.id = t.department_id join hub.cycles c on c.id = t.cycle_id
        where t.chapter_id = hub.chapter() and t.status = 'active' and c.status not in ('draft', 'archived')
          and hub.can_edit_material(t.department_id) and (${d.track_id} = 'all' or t.id::text = ${d.track_id})
        order by d.name`;
      if (tracks.length === 0) throw new Error("not_found");
      // One person can run the whole thing: mark yourself available for exactly these hours first.
      if (d.add_me) {
        for (const w of windows) {
          await tx`insert into hub.availability (chapter_id, cycle_id, staff_member_id, starts_at, ends_at, mode)
                   select hub.chapter(), ${tracks[0]!.cycle_id}, ${viewer.staff.staffMemberId}, ${w.from}, ${w.to}, ${d.mode}
                   where not exists (select 1 from hub.availability av where av.staff_member_id = ${viewer.staff.staffMemberId}
                                     and av.cycle_id = ${tracks[0]!.cycle_id} and av.starts_at <= ${w.from} and av.ends_at >= ${w.to}
                                     and av.mode in ('either', ${d.mode}))`;
        }
      }
      let n = 0;
      for (const t of tracks) {
        for (const w of windows) {
          const [r] = await tx<{ n: number }[]>`select hub.generate_slots(${t.id}, ${w.from}, ${w.to}, ${d.mode}, ${d.location_id || null}, ${d.buffer}) as n`;
          n += r!.n;
        }
      }
      if (n > 0) return { n, tracks };
      // Explain why nothing could be created (for the first department; the rule is the same for all).
      const t = tracks[0]!;
      const [why] = await tx<{ eligible: number; available: number }[]>`
        select count(distinct sm.id)::int as eligible,
               count(distinct sm.id) filter (where exists (
                 select 1 from hub.availability av where av.staff_member_id = sm.id and av.cycle_id = ${t.cycle_id}
                   and av.starts_at < ${windows[windows.length - 1]!.to} and av.ends_at > ${windows[0]!.from} and av.mode in ('either', ${d.mode})))::int as available
        from hub.staff_members sm join hub.role_assignments ra on ra.staff_member_id = sm.id
        where sm.chapter_id = hub.chapter() and sm.status = 'active' and ra.revoked_at is null
          and ((ra.role = 'interviewer' and (ra.department_id is null or ra.department_id = ${t.department_id}))
               or (ra.role = 'department_lead' and ra.department_id = ${t.department_id}))`;
      return { n: 0, tracks, why: why! };
    });
    revalidatePath("/hub/scheduling");
    const where = result.tracks.length === 1 ? result.tracks[0]!.department : `all ${result.tracks.length} departments`;
    const span = days.length === 1 ? "" : ` over ${days.length} days`;
    if (result.n > 0) return { error: null, ok: `${result.n} bookable ${result.n === 1 ? "slot" : "slots"} created for ${where}${span}.` };
    const { need, minutes, department } = result.tracks[0]!;
    const people = (n: number) => `${n} interviewer${n === 1 ? "" : "s"}`;
    if (!result.why || result.why.eligible === 0) {
      return { error: `No slots were created: nobody can interview for ${department} yet. Give someone the Interviewer role in Organization → Members and roles.` };
    }
    if (result.why.available < need) {
      return { error: `No slots were created: each slot needs ${people(need)} available, and ${result.why.available === 0 ? "nobody has" : `only ${people(result.why.available)} ${result.why.available === 1 ? "has" : "have"}`} added availability for these hours. Tick "Add me as available for these times", or add availability first.` };
    }
    return { error: `No slots were created: each slot needs ${people(need)} free for the whole ${minutes} minutes, and these hours are already taken by other slots or interviews, or are shorter than one interview.` };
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
