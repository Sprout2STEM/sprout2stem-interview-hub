"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireStaff } from "@/lib/auth/viewer";
import { withStaff } from "@/lib/db/context";
import { zonedLocalToUtc } from "@/lib/format";
import { staffError } from "@/lib/staff/errors";

export interface S { error: string | null; ok?: string | null }

const optDate = z.string().optional().transform((v) => (v ? v : null));
async function tzOf(userId: string) {
  return withStaff(userId, async (tx) => (await tx<{ tz: string }[]>`select timezone as tz from hub.chapters where id = hub.chapter()`)[0]!.tz);
}

const cycleFields = z.object({
  name: z.string().trim().min(3, "Enter a name.").max(120),
  description: z.string().trim().max(1000).optional().default(""),
  opens_at: optDate, closes_at: optDate, interviews_start: optDate, interviews_end: optDate, decision_release_at: optDate,
  max_department_choices: z.coerce.number().int().min(1).max(10),
  hear_back_note: z.string().trim().min(1, "Tell applicants when they'll hear back.").max(500).optional(),
  choices_ranked: z.string().optional().transform((v) => v === "on"),
  interview_structure: z.enum(["combined", "per_department"]),
  screening_enabled: z.string().optional().transform((v) => v === "on"),
  min_interviewers: z.coerce.number().int().min(1).max(4),
  interview_minutes: z.coerce.number().int().min(15).max(45),
  reschedule_limit: z.coerce.number().int().min(0).max(5),
  reschedule_cutoff_hours: z.coerce.number().int().min(0).max(168),
});

export async function createCycleAction(_prev: S, form: FormData): Promise<S> {
  const viewer = await requireStaff({ roles: ["president", "coordinator"] });
  const p = cycleFields.safeParse(Object.fromEntries(form));
  if (!p.success) return { error: p.error.issues[0]!.message };
  const tz = await tzOf(viewer.userId);
  const d = p.data;
  const at = (v: string | null) => (v ? zonedLocalToUtc(v, tz) : null);
  const slug = d.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "").slice(0, 50) + "-" + Date.now().toString(36).slice(-4);
  let id = "";
  try {
    id = await withStaff(viewer.userId, async (tx) => {
      const [row] = await tx<{ id: string }[]>`
        insert into hub.cycles (chapter_id, name, slug, description, opens_at, closes_at, interviews_start, interviews_end, decision_release_at,
          max_department_choices, choices_ranked, interview_structure, screening_enabled, min_interviewers, interview_minutes, reschedule_limit, reschedule_cutoff_hours)
        values (hub.chapter(), ${d.name}, ${slug}, ${d.description}, ${at(d.opens_at)}, ${at(d.closes_at)}, ${at(d.interviews_start)}, ${at(d.interviews_end)},
          ${at(d.decision_release_at)}, ${d.max_department_choices}, ${d.choices_ranked}, ${d.interview_structure}, ${d.screening_enabled},
          ${d.min_interviewers}, ${d.interview_minutes}, ${d.reschedule_limit}, ${d.reschedule_cutoff_hours})
        returning id`;
      await tx`insert into hub.form_versions (chapter_id, cycle_id, version) values (hub.chapter(), ${row!.id}, 1)`;
      await tx`select hub.audit('cycle.created', 'cycle', ${row!.id})`;
      return row!.id;
    });
  } catch (e) {
    return { error: staffError(e) };
  }
  redirect(`/hub/cycles/${id}`);
}

export async function updateCycleAction(_prev: S, form: FormData): Promise<S> {
  const viewer = await requireStaff({ roles: ["president", "coordinator"] });
  const id = z.uuid().safeParse(form.get("cycle_id"));
  const p = cycleFields.safeParse(Object.fromEntries(form));
  if (!id.success || !p.success) return { error: p.success ? "Invalid cycle." : p.error.issues[0]!.message };
  const tz = await tzOf(viewer.userId);
  const d = p.data;
  const at = (v: string | null) => (v ? zonedLocalToUtc(v, tz) : null);
  if (d.min_interviewers < 2) {
    // Allowed by the database (minimum 1), but the two-interviewer safeguard is the documented default.
  }
  try {
    await withStaff(viewer.userId, async (tx) => {
      await tx`update hub.cycles set name = ${d.name}, description = ${d.description}, opens_at = ${at(d.opens_at)}, closes_at = ${at(d.closes_at)},
        interviews_start = ${at(d.interviews_start)}, interviews_end = ${at(d.interviews_end)}, decision_release_at = ${at(d.decision_release_at)},
        max_department_choices = ${d.max_department_choices}, choices_ranked = ${d.choices_ranked}, interview_structure = ${d.interview_structure},
        screening_enabled = ${d.screening_enabled}, min_interviewers = ${d.min_interviewers}, interview_minutes = ${d.interview_minutes},
        reschedule_limit = ${d.reschedule_limit}, reschedule_cutoff_hours = ${d.reschedule_cutoff_hours}
        where id = ${id.data}`;
      if (d.hear_back_note) await tx`update hub.cycles set hear_back_note = ${d.hear_back_note} where id = ${id.data}`;
      await tx`select hub.audit('cycle.updated', 'cycle', ${id.data}, ${tx.json({ min_interviewers: d.min_interviewers })})`;
    });
  } catch (e) {
    return { error: staffError(e) };
  }
  revalidatePath(`/hub/cycles/${id.data}`);
  return { error: null, ok: "Settings saved." };
}

export async function approveCycleAction(_prev: S, form: FormData): Promise<S> {
  const viewer = await requireStaff({ roles: ["president"] });
  const id = z.uuid().parse(form.get("cycle_id"));
  try {
    await withStaff(viewer.userId, (tx) => tx`select hub.approve_cycle(${id})`);
  } catch (e) {
    return { error: staffError(e) };
  }
  revalidatePath(`/hub/cycles/${id}`);
  return { error: null, ok: "Cycle approved." };
}

export async function setStatusAction(_prev: S, form: FormData): Promise<S> {
  const viewer = await requireStaff({ roles: ["president", "coordinator"] });
  const p = z.object({ cycle_id: z.uuid(), status: z.enum(["draft", "open", "reviewing", "interviewing", "deliberating", "decided", "archived"]) }).safeParse(Object.fromEntries(form));
  if (!p.success) return { error: "Choose a status." };
  try {
    await withStaff(viewer.userId, async (tx) => {
      if (p.data.status === "open") {
        const [f] = await tx<{ n: number }[]>`select count(*)::int as n from hub.form_versions where cycle_id = ${p.data.cycle_id} and status = 'published'`;
        if (!f?.n) throw new Error("launch_blocked: publish the application form before opening the cycle");
        const [t] = await tx<{ n: number }[]>`select count(*)::int as n from hub.tracks where cycle_id = ${p.data.cycle_id} and status = 'active'`;
        if (!t?.n) throw new Error("launch_blocked: add at least one department track before opening the cycle");
      }
      await tx`update hub.cycles set status = ${p.data.status} where id = ${p.data.cycle_id}`;
      await tx`select hub.audit('cycle.status_changed', 'cycle', ${p.data.cycle_id}, ${tx.json({ status: p.data.status })})`;
    });
  } catch (e) {
    return { error: staffError(e) };
  }
  revalidatePath(`/hub/cycles/${p.data.cycle_id}`);
  return { error: null, ok: "Status updated." };
}

export async function addDepartmentAction(_prev: S, form: FormData): Promise<S> {
  const viewer = await requireStaff({ roles: ["super_admin", "president", "coordinator"] });
  const p = z.object({ name: z.string().trim().min(2, "Enter a name.").max(80), description: z.string().trim().max(500).optional().default("") }).safeParse(Object.fromEntries(form));
  if (!p.success) return { error: p.error.issues[0]!.message };
  const slug = p.data.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "").slice(0, 40);
  try {
    await withStaff(viewer.userId, (tx) => tx`insert into hub.departments (chapter_id, name, slug, description) values (hub.chapter(), ${p.data.name}, ${slug}, ${p.data.description})`);
  } catch (e) {
    return { error: staffError(e) };
  }
  revalidatePath("/hub/cycles");
  return { error: null, ok: "Department added." };
}

/**
 * Renames a department or changes its description. Rounds still being set up or open show the new
 * name (their tracks follow, unless a track was given its own name); later rounds keep the name they
 * ran with. The department's interview kit and rubric follow when they still carry the default names.
 */
export async function updateDepartmentAction(_prev: S, form: FormData): Promise<S> {
  const viewer = await requireStaff({ roles: ["president", "coordinator"] });
  const p = z.object({
    id: z.uuid(),
    name: z.string().trim().min(2, "Enter a name.").max(80),
    description: z.string().trim().max(500).optional().default(""),
  }).safeParse(Object.fromEntries(form));
  if (!p.success) return { error: p.error.issues[0]!.message };
  const d = p.data;
  try {
    await withStaff(viewer.userId, async (tx) => {
      const [old] = await tx<{ name: string }[]>`select name from hub.departments where id = ${d.id} and chapter_id = hub.chapter()`;
      if (!old) throw new Error("not_found");
      const updated = await tx`update hub.departments set name = ${d.name}, description = ${d.description} where id = ${d.id} returning id`;
      if (updated.length === 0) throw new Error("not_authorized");
      await tx`update hub.tracks t set name = ${d.name} from hub.cycles c
               where c.id = t.cycle_id and t.department_id = ${d.id} and c.status in ('draft', 'open') and t.name = ${old.name}`;
      await tx`update hub.kits set name = ${`${d.name} interview kit`} where department_id = ${d.id} and name = ${`${old.name} interview kit`}`;
      await tx`update hub.rubrics set name = ${`${d.name} rubric`} where department_id = ${d.id} and name = ${`${old.name} rubric`}`;
      await tx`select hub.audit('department.updated', 'department', ${d.id}, ${tx.json({ from: old.name, to: d.name })})`;
    });
  } catch (e) {
    return { error: staffError(e) };
  }
  revalidatePath("/hub/cycles", "layout");
  return { error: null, ok: "Department saved." };
}

/**
 * Removes a department from recruiting (or restores it). Removing closes it in rounds still being set
 * up or open, so applicants can no longer choose it; it's refused while an application in such a round
 * has chosen it. Nothing is deleted: past rounds, kits and rubrics keep their history.
 */
export async function setDepartmentActiveAction(_prev: S, form: FormData): Promise<S> {
  const viewer = await requireStaff({ roles: ["president", "coordinator"] });
  const p = z.object({ id: z.uuid(), active: z.enum(["true", "false"]) }).safeParse(Object.fromEntries(form));
  if (!p.success) return { error: "Choose a department." };
  const active = p.data.active === "true";
  try {
    await withStaff(viewer.userId, async (tx) => {
      const [dep] = await tx<{ name: string }[]>`select name from hub.departments where id = ${p.data.id} and chapter_id = hub.chapter()`;
      if (!dep) throw new Error("not_found");
      if (!active) {
        const [chosen] = await tx<{ n: number }[]>`
          select count(distinct ac.application_id)::int as n from hub.application_choices ac
          join hub.tracks t on t.id = ac.track_id join hub.cycles c on c.id = t.cycle_id
          where t.department_id = ${p.data.id} and c.status in ('draft', 'open')`;
        if ((chosen?.n ?? 0) > 0) {
          throw new Error(`launch_blocked: ${chosen!.n} application(s) in a current round chose ${dep.name}, so it can't be removed until applications for that round have closed`);
        }
      }
      const updated = await tx`update hub.departments set active = ${active} where id = ${p.data.id} returning id`;
      if (updated.length === 0) throw new Error("not_authorized");
      await tx`update hub.tracks t set status = ${active ? "active" : "closed"} from hub.cycles c
               where c.id = t.cycle_id and t.department_id = ${p.data.id} and c.status in ('draft', 'open')
                 and t.status = ${active ? "closed" : "active"}`;
      await tx`select hub.audit(${active ? "department.restored" : "department.removed"}, 'department', ${p.data.id}, ${tx.json({ name: dep.name })})`;
    });
  } catch (e) {
    return { error: staffError(e) };
  }
  revalidatePath("/hub/cycles", "layout");
  return { error: null, ok: active ? "Department restored." : "Department removed from recruiting." };
}

export async function addTrackAction(_prev: S, form: FormData): Promise<S> {
  const viewer = await requireStaff({ roles: ["president", "coordinator", "department_lead"] });
  const p = z.object({
    cycle_id: z.uuid(), department_id: z.uuid({ error: "Choose a department." }), description: z.string().trim().max(500).optional().default(""),
    capacity: z.coerce.number().int().min(0).max(500).optional().or(z.literal("")),
    kit_id: z.uuid().optional().or(z.literal("")), rubric_id: z.uuid().optional().or(z.literal("")),
  }).safeParse(Object.fromEntries(form));
  if (!p.success) return { error: p.error.issues[0]!.message };
  const d = p.data;
  try {
    await withStaff(viewer.userId, async (tx) => {
      const [dep] = await tx<{ name: string }[]>`select name from hub.departments where id = ${d.department_id}`;
      await tx`insert into hub.tracks (chapter_id, cycle_id, department_id, name, description, capacity, kit_id, rubric_id)
               values (hub.chapter(), ${d.cycle_id}, ${d.department_id}, ${dep?.name ?? "Track"}, ${d.description},
                       ${d.capacity === "" || d.capacity === undefined ? null : d.capacity}, ${d.kit_id || null}, ${d.rubric_id || null})
               on conflict (cycle_id, department_id) do update set description = excluded.description, capacity = excluded.capacity,
                 kit_id = excluded.kit_id, rubric_id = excluded.rubric_id`;
    });
  } catch (e) {
    return { error: staffError(e) };
  }
  revalidatePath(`/hub/cycles/${d.cycle_id}`);
  return { error: null, ok: "Department track saved." };
}

// ───────── Form builder ─────────

export async function newFormVersionAction(_prev: S, form: FormData): Promise<S> {
  const viewer = await requireStaff({ roles: ["president", "coordinator"] });
  const cycleId = z.uuid().parse(form.get("cycle_id"));
  try {
    await withStaff(viewer.userId, async (tx) => {
      const [draft] = await tx<{ id: string }[]>`select id from hub.form_versions where cycle_id = ${cycleId} and status = 'draft'`;
      if (draft) return;
      const [max] = await tx<{ v: number; published: string | null }[]>`
        select coalesce(max(version), 0) as v, (select id from hub.form_versions where cycle_id = ${cycleId} and status = 'published') as published
        from hub.form_versions where cycle_id = ${cycleId}`;
      const [nv] = await tx<{ id: string }[]>`insert into hub.form_versions (chapter_id, cycle_id, version) values (hub.chapter(), ${cycleId}, ${max!.v + 1}) returning id`;
      if (max!.published) {
        await tx`insert into hub.form_questions (chapter_id, form_version_id, track_id, position, kind, label, help_text, required, options, max_length)
                 select chapter_id, ${nv!.id}, track_id, position, kind, label, help_text, required, options, max_length
                 from hub.form_questions where form_version_id = ${max!.published}`;
      }
    });
  } catch (e) {
    return { error: staffError(e) };
  }
  revalidatePath(`/hub/cycles/${cycleId}`);
  return { error: null, ok: "New draft version created from the published form." };
}

export async function addQuestionAction(_prev: S, form: FormData): Promise<S> {
  const viewer = await requireStaff({ roles: ["president", "coordinator", "department_lead"] });
  const p = z.object({
    cycle_id: z.uuid(), form_version_id: z.uuid(), track_id: z.uuid().optional().or(z.literal("")),
    kind: z.enum(["short_text", "long_text", "single_choice", "multi_choice", "yes_no", "url"]),
    label: z.string().trim().min(3, "Write the question.").max(500), help_text: z.string().trim().max(500).optional().default(""),
    required: z.string().optional().transform((v) => v === "on"),
    options: z.string().optional().default(""), max_length: z.coerce.number().int().min(1).max(10000).optional().or(z.literal("")),
    position: z.coerce.number().int().min(1).max(999),
  }).safeParse(Object.fromEntries(form));
  if (!p.success) return { error: p.error.issues[0]!.message };
  const d = p.data;
  const options = d.options.split(/\n|,/).map((o) => o.trim()).filter(Boolean).slice(0, 20);
  if ((d.kind === "single_choice" || d.kind === "multi_choice") && options.length < 2) return { error: "Add at least two options, one per line." };
  try {
    await withStaff(viewer.userId, (tx) =>
      tx`insert into hub.form_questions (chapter_id, form_version_id, track_id, position, kind, label, help_text, required, options, max_length)
         values (hub.chapter(), ${d.form_version_id}, ${d.track_id || null}, ${d.position}, ${d.kind}, ${d.label}, ${d.help_text}, ${d.required},
                 ${tx.json(options)}, ${d.max_length === "" || d.max_length === undefined ? null : d.max_length})`);
  } catch (e) {
    return { error: staffError(e) };
  }
  revalidatePath(`/hub/cycles/${d.cycle_id}`);
  return { error: null, ok: "Question added." };
}

export async function deleteQuestionAction(_prev: S, form: FormData): Promise<S> {
  const viewer = await requireStaff({ roles: ["president", "coordinator", "department_lead"] });
  const p = z.object({ cycle_id: z.uuid(), id: z.uuid() }).safeParse(Object.fromEntries(form));
  if (!p.success) return { error: "Invalid question." };
  try {
    await withStaff(viewer.userId, (tx) => tx`delete from hub.form_questions where id = ${p.data.id}`);
  } catch (e) {
    return { error: staffError(e) };
  }
  revalidatePath(`/hub/cycles/${p.data.cycle_id}`);
  return { error: null, ok: "Question removed." };
}

export async function publishFormAction(_prev: S, form: FormData): Promise<S> {
  const viewer = await requireStaff({ roles: ["president", "coordinator"] });
  const p = z.object({ cycle_id: z.uuid(), form_version_id: z.uuid() }).safeParse(Object.fromEntries(form));
  if (!p.success) return { error: "Invalid form." };
  try {
    await withStaff(viewer.userId, async (tx) => {
      const [n] = await tx<{ n: number }[]>`select count(*)::int as n from hub.form_questions where form_version_id = ${p.data.form_version_id}`;
      if (!n?.n) throw new Error("launch_blocked: add at least one question before publishing");
      await tx`update hub.form_versions set status = 'retired' where cycle_id = ${p.data.cycle_id} and status = 'published'`;
      await tx`update hub.form_versions set status = 'published', published_at = now(), published_by = ${viewer.userId} where id = ${p.data.form_version_id} and status = 'draft'`;
      await tx`select hub.audit('form.published', 'form_version', ${p.data.form_version_id})`;
    });
  } catch (e) {
    return { error: staffError(e) };
  }
  revalidatePath(`/hub/cycles/${p.data.cycle_id}`);
  return { error: null, ok: "Form published. Existing applications keep the version they started with." };
}

export async function updateQuestionAction(_prev: S, form: FormData): Promise<S> {
  const viewer = await requireStaff({ roles: ["president", "coordinator", "department_lead"] });
  const p = z.object({
    cycle_id: z.uuid(), id: z.uuid(), track_id: z.uuid().optional().or(z.literal("")),
    kind: z.enum(["short_text", "long_text", "single_choice", "multi_choice", "yes_no", "url"]),
    label: z.string().trim().min(3, "Write the question.").max(500), help_text: z.string().trim().max(500).optional().default(""),
    required: z.string().optional().transform((v) => v === "on"),
    options: z.string().optional().default(""), max_length: z.coerce.number().int().min(1).max(10000).optional().or(z.literal("")),
    position: z.coerce.number().int().min(1).max(999),
  }).safeParse(Object.fromEntries(form));
  if (!p.success) return { error: p.error.issues[0]!.message };
  const d = p.data;
  const options = d.options.split(/\n|,/).map((o) => o.trim()).filter(Boolean).slice(0, 20);
  if ((d.kind === "single_choice" || d.kind === "multi_choice") && options.length < 2) return { error: "Add at least two options, one per line." };
  try {
    const rows = await withStaff(viewer.userId, (tx) =>
      tx`update hub.form_questions set track_id = ${d.track_id || null}, position = ${d.position}, kind = ${d.kind}, label = ${d.label},
           help_text = ${d.help_text}, required = ${d.required}, options = ${tx.json(options)},
           max_length = ${d.max_length === "" || d.max_length === undefined ? null : d.max_length}
         where id = ${d.id} returning id`);
    if (!rows.length) return { error: "Question not found." };
  } catch (e) {
    return { error: staffError(e) };
  }
  revalidatePath(`/hub/cycles/${d.cycle_id}`);
  return { error: null, ok: "Question saved." };
}
