"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireStaff } from "@/lib/auth/viewer";
import { withStaff } from "@/lib/db/context";
import { staffError } from "@/lib/staff/errors";

export interface S { error: string | null; ok?: string | null }

const MATERIAL_ROLES = ["president", "coordinator", "department_lead"] as const;

export async function addBankQuestionAction(_prev: S, form: FormData): Promise<S> {
  const viewer = await requireStaff({ roles: [...MATERIAL_ROLES] });
  const p = z.object({
    prompt: z.string().trim().min(5, "Write the question.").max(1000), guidance: z.string().trim().max(1000).optional().default(""),
    competency_id: z.uuid().optional().or(z.literal("")), department_id: z.uuid().optional().or(z.literal("")),
  }).safeParse(Object.fromEntries(form));
  if (!p.success) return { error: p.error.issues[0]!.message };
  try {
    await withStaff(viewer.userId, (tx) =>
      tx`insert into hub.questions (chapter_id, department_id, competency_id, prompt, guidance)
         values (hub.chapter(), ${p.data.department_id || null}, ${p.data.competency_id || null}, ${p.data.prompt}, ${p.data.guidance})`);
  } catch (e) {
    return { error: staffError(e) };
  }
  revalidatePath("/hub/materials");
  return { error: null, ok: "Question added to the bank." };
}

export async function createRubricAction(_prev: S, form: FormData): Promise<S> {
  const viewer = await requireStaff({ roles: [...MATERIAL_ROLES] });
  const name = String(form.get("name") ?? "").trim();
  const department = String(form.get("department_id") ?? "") || null;
  if (name.length < 3) return { error: "Name the rubric." };
  const criteria: { name: string; levels: string[] }[] = [];
  for (let i = 0; i < 6; i++) {
    const cname = String(form.get(`c${i}_name`) ?? "").trim();
    if (!cname) continue;
    const levels = [1, 2, 3, 4].map((l) => String(form.get(`c${i}_l${l}`) ?? "").trim());
    if (levels.some((l) => l.length < 5)) return { error: `Describe all four levels for “${cname}” (at least 5 characters each).` };
    criteria.push({ name: cname.slice(0, 120), levels: levels.map((l) => l.slice(0, 500)) });
  }
  if (criteria.length < 2) return { error: "Add at least two criteria." };
  try {
    await withStaff(viewer.userId, async (tx) => {
      const [r] = await tx<{ id: string }[]>`insert into hub.rubrics (chapter_id, department_id, name) values (hub.chapter(), ${department}, ${name}) returning id`;
      for (const [i, c] of criteria.entries()) {
        const [cr] = await tx<{ id: string }[]>`insert into hub.rubric_criteria (chapter_id, rubric_id, name, position) values (hub.chapter(), ${r!.id}, ${c.name}, ${i + 1}) returning id`;
        for (const [l, text] of c.levels.entries()) {
          await tx`insert into hub.rubric_levels (chapter_id, criterion_id, level, descriptor) values (hub.chapter(), ${cr!.id}, ${l + 1}, ${text})`;
        }
      }
      await tx`select hub.audit('rubric.created', 'rubric', ${r!.id})`;
    });
  } catch (e) {
    return { error: staffError(e) };
  }
  revalidatePath("/hub/materials");
  return { error: null, ok: "Draft rubric created. Review it, then publish." };
}

export async function createKitAction(_prev: S, form: FormData): Promise<S> {
  const viewer = await requireStaff({ roles: [...MATERIAL_ROLES] });
  const name = String(form.get("name") ?? "").trim();
  const department = String(form.get("department_id") ?? "") || null;
  if (name.length < 3) return { error: "Name the kit." };
  const ids = form.getAll("question_ids").map(String).filter((v) => /^[0-9a-f-]{36}$/.test(v)).slice(0, 10);
  if (ids.length < 2) return { error: "Choose at least two questions." };
  try {
    await withStaff(viewer.userId, async (tx) => {
      const [k] = await tx<{ id: string }[]>`insert into hub.kits (chapter_id, department_id, name) values (hub.chapter(), ${department}, ${name}) returning id`;
      for (const [i, qid] of ids.entries()) {
        const minutes = Math.min(20, Math.max(1, Number(form.get(`minutes_${qid}`)) || 5));
        await tx`insert into hub.kit_items (chapter_id, kit_id, question_id, position, minutes) values (hub.chapter(), ${k!.id}, ${qid}, ${i + 1}, ${minutes})`;
      }
      await tx`update hub.kits set duration_minutes = (select sum(minutes) from hub.kit_items where kit_id = ${k!.id}) where id = ${k!.id}`;
      await tx`select hub.audit('kit.created', 'kit', ${k!.id})`;
    });
  } catch (e) {
    return { error: staffError(e) };
  }
  revalidatePath("/hub/materials");
  return { error: null, ok: "Draft kit created. Review it, then publish." };
}

export async function publishMaterialAction(_prev: S, form: FormData): Promise<S> {
  const viewer = await requireStaff({ roles: [...MATERIAL_ROLES] });
  const p = z.object({ kind: z.enum(["kit", "rubric"]), id: z.uuid() }).safeParse(Object.fromEntries(form));
  if (!p.success) return { error: "Invalid item." };
  try {
    const rows = await withStaff(viewer.userId, async (tx) => {
      const r = p.data.kind === "kit"
        ? await tx`update hub.kits set status = 'published' where id = ${p.data.id} and status = 'draft' returning id`
        : await tx`update hub.rubrics set status = 'published' where id = ${p.data.id} and status = 'draft' returning id`;
      if (r.length) await tx`select hub.audit(${p.data.kind + ".published"}, ${p.data.kind}, ${p.data.id})`;
      return r;
    });
    if (!rows.length) return { error: "Only drafts you're allowed to edit can be published." };
  } catch (e) {
    return { error: staffError(e) };
  }
  revalidatePath("/hub/materials");
  return { error: null, ok: "Published. It can now be attached to a department track. Published versions can't be edited." };
}
