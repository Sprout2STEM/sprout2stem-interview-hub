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
    add_me: z.literal("on").optional(),
  }).safeParse(Object.fromEntries(form));
  if (!p.success) return { error: p.error.issues[0]!.message };
  const tz = await chapterTz(viewer.userId);
  const from = zonedLocalToUtc(p.data.from, tz);
  const to = zonedLocalToUtc(p.data.to, tz);
  if (to <= from) return { error: "The end must be after the start." };
  try {
    const result = await withStaff(viewer.userId, async (tx) => {
      const [track] = await tx<{ cycle_id: string; department_id: string; department: string; need: number; minutes: number }[]>`
        select t.cycle_id, t.department_id, d.name as department, c.min_interviewers as need, c.interview_minutes as minutes
        from hub.tracks t join hub.departments d on d.id = t.department_id join hub.cycles c on c.id = t.cycle_id
        where t.id = ${p.data.track_id}`;
      if (!track) throw new Error("not_found");
      // One person can run the whole thing: mark yourself available for exactly these times first.
      if (p.data.add_me) {
        await tx`insert into hub.availability (chapter_id, cycle_id, staff_member_id, starts_at, ends_at, mode)
                 select hub.chapter(), ${track.cycle_id}, ${viewer.staff.staffMemberId}, ${from}, ${to}, ${p.data.mode}
                 where not exists (select 1 from hub.availability av where av.staff_member_id = ${viewer.staff.staffMemberId}
                                   and av.cycle_id = ${track.cycle_id} and av.starts_at <= ${from} and av.ends_at >= ${to}
                                   and av.mode in ('either', ${p.data.mode}))`;
      }
      const [r] = await tx<{ n: number }[]>`select hub.generate_slots(${p.data.track_id}, ${from}, ${to}, ${p.data.mode}, ${p.data.location_id || null}, ${p.data.buffer}) as n`;
      if (r!.n > 0) return { n: r!.n, track };
      // Explain why nothing could be created.
      const [why] = await tx<{ eligible: number; available: number }[]>`
        select count(distinct sm.id)::int as eligible,
               count(distinct sm.id) filter (where exists (
                 select 1 from hub.availability av where av.staff_member_id = sm.id and av.cycle_id = ${track.cycle_id}
                   and av.starts_at < ${to} and av.ends_at > ${from} and av.mode in ('either', ${p.data.mode})))::int as available
        from hub.staff_members sm join hub.role_assignments ra on ra.staff_member_id = sm.id
        where sm.chapter_id = hub.chapter() and sm.status = 'active' and ra.revoked_at is null
          and ((ra.role = 'interviewer' and (ra.department_id is null or ra.department_id = ${track.department_id}))
               or (ra.role = 'department_lead' and ra.department_id = ${track.department_id}))`;
      return { n: 0, track, why: why! };
    });
    revalidatePath("/hub/scheduling");
    if (result.n > 0) return { error: null, ok: `${result.n} bookable ${result.n === 1 ? "slot" : "slots"} created for ${result.track.department}.` };
    const { need, minutes, department } = result.track;
    const people = (n: number) => `${n} interviewer${n === 1 ? "" : "s"}`;
    if (!result.why || result.why.eligible === 0) {
      return { error: `No slots were created: nobody can interview for ${department} yet. Give someone the Interviewer role in Organization → Members and roles.` };
    }
    if (result.why.available < need) {
      return { error: `No slots were created: each slot needs ${people(need)} available, and ${result.why.available === 0 ? "nobody has" : `only ${people(result.why.available)} ${result.why.available === 1 ? "has" : "have"}`} added availability for this time. Tick "Add me as available for these times", or add availability first.` };
    }
    return { error: `No slots were created: each slot needs ${people(need)} free for the whole ${minutes} minutes, and this time is already taken by other slots or interviews, or is shorter than one interview.` };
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
