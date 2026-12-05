import type { Metadata } from "next";
import { addBankQuestionAction, createKitAction, createRubricAction, publishMaterialAction } from "./actions";
import { ActionForm } from "@/components/action-form";
import { Badge, Field, Input, PageHeader, Panel, Select, Textarea } from "@/components/ui";
import { requireStaff } from "@/lib/auth/viewer";
import { withStaff } from "@/lib/db/context";

export const metadata: Metadata = { title: "Kits and rubrics" };
export const dynamic = "force-dynamic";

export default async function MaterialsPage() {
  const viewer = await requireStaff({ roles: ["president", "coordinator", "department_lead"] });
  const d = await withStaff(viewer.userId, async (tx) => ({
    departments: await tx<{ id: string; name: string }[]>`select id, name from hub.departments where chapter_id = hub.chapter() and active and hub.can_edit_material(id) order by name`,
    canEditShared: (await tx<{ ok: boolean }[]>`select hub.can_edit_material(null) as ok`)[0]?.ok ?? false,
    competencies: await tx<{ id: string; name: string }[]>`select id, name from hub.competencies where chapter_id = hub.chapter() order by name`,
    questions: await tx<{ id: string; prompt: string; guidance: string; competency: string | null; department: string | null }[]>`
      select q.id, q.prompt, q.guidance, c.name as competency, d.name as department from hub.questions q
      left join hub.competencies c on c.id = q.competency_id left join hub.departments d on d.id = q.department_id
      where q.chapter_id = hub.chapter() and q.active order by d.name nulls first, q.created_at`,
    rubrics: await tx<{ id: string; name: string; status: string; department: string | null; editable: boolean; criteria: { name: string; levels: string[] }[] }[]>`
      select r.id, r.name, r.status, d.name as department, hub.can_edit_material(r.department_id) as editable,
             coalesce((select json_agg(json_build_object('name', rc.name, 'levels',
                (select json_agg(rl.descriptor order by rl.level) from hub.rubric_levels rl where rl.criterion_id = rc.id)) order by rc.position)
               from hub.rubric_criteria rc where rc.rubric_id = r.id), '[]') as criteria
      from hub.rubrics r left join hub.departments d on d.id = r.department_id where r.chapter_id = hub.chapter() and r.status <> 'retired' order by r.created_at desc`,
    kits: await tx<{ id: string; name: string; status: string; department: string | null; duration_minutes: number; editable: boolean; items: { prompt: string; minutes: number }[] }[]>`
      select k.id, k.name, k.status, d.name as department, k.duration_minutes, hub.can_edit_material(k.department_id) as editable,
             coalesce((select json_agg(json_build_object('prompt', q.prompt, 'minutes', ki.minutes) order by ki.position)
               from hub.kit_items ki join hub.questions q on q.id = ki.question_id where ki.kit_id = k.id), '[]') as items
      from hub.kits k left join hub.departments d on d.id = k.department_id where k.chapter_id = hub.chapter() and k.status <> 'retired' order by k.created_at desc`,
  }));
  const scopeOptions = (
    <>
      {d.canEditShared && <option value="">All departments (shared)</option>}
      {d.departments.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
    </>
  );

  return (
    <div className="space-y-8">
      <PageHeader title="Kits and rubrics" description="Every applicant in a department is asked the same kit and scored on the same rubric. Published versions are locked so evaluations stay comparable; make a new version to change one." />

      <section aria-labelledby="rubrics" className="space-y-4">
        <h2 id="rubrics" className="text-xl">Rubrics</h2>
        {d.rubrics.map((r) => (
          <Panel key={r.id} title={r.name} description={`${r.department ?? "All departments"} · ${r.criteria.length} criteria`}
            actions={<span className="flex items-center gap-2"><Badge tone={r.status === "published" ? "leaf" : "pollen"}>{r.status}</Badge>
              {r.status === "draft" && r.editable && <ActionForm action={publishMaterialAction} submitLabel="Publish" variant="secondary" className="contents" hidden={{ kind: "rubric", id: r.id }} />}</span>}>
            <details>
              <summary className="cursor-pointer font-semibold">Show level descriptions</summary>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full min-w-[40rem] border-collapse text-left text-sm">
                  <thead><tr><th className="border-b border-line py-2 pr-3">Criterion</th>{[1, 2, 3, 4].map((l) => <th key={l} className="border-b border-line py-2 pr-3">{l}</th>)}</tr></thead>
                  <tbody>{r.criteria.map((c) => <tr key={c.name} className="align-top"><th scope="row" className="border-b border-line py-2 pr-3">{c.name}</th>{(c.levels ?? []).map((t, i) => <td key={i} className="border-b border-line py-2 pr-3 text-ink-2">{t}</td>)}</tr>)}</tbody>
                </table>
              </div>
            </details>
          </Panel>
        ))}
        <Panel title="New rubric" description="Describe what an answer looks like at each level, so a 3 means the same thing to every interviewer.">
          <ActionForm action={createRubricAction} submitLabel="Create draft rubric" variant="secondary">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Name" htmlFor="r-name"><Input id="r-name" name="name" /></Field>
              <Field label="Department" htmlFor="r-dep"><Select id="r-dep" name="department_id">{scopeOptions}</Select></Field>
            </div>
            {[0, 1, 2, 3].map((i) => (
              <fieldset key={i} className="rounded-[var(--radius-control)] border border-line p-3">
                <legend className="px-1 font-semibold">Criterion {i + 1}{i >= 2 && " (optional)"}</legend>
                <Field label="Name" htmlFor={`c${i}_name`}><Input id={`c${i}_name`} name={`c${i}_name`} placeholder={["Communication", "Teamwork", "Curiosity", "Reliability"][i]} /></Field>
                <div className="mt-2 grid gap-2 sm:grid-cols-4">
                  {[1, 2, 3, 4].map((l) => <Field key={l} label={`Level ${l}`} htmlFor={`c${i}_l${l}`}><Textarea id={`c${i}_l${l}`} name={`c${i}_l${l}`} className="min-h-16 text-sm" /></Field>)}
                </div>
              </fieldset>
            ))}
          </ActionForm>
        </Panel>
      </section>

      <section aria-labelledby="kits" className="space-y-4">
        <h2 id="kits" className="text-xl">Interview kits</h2>
        {d.kits.map((k) => (
          <Panel key={k.id} title={k.name} description={`${k.department ?? "All departments"} · ${k.duration_minutes} minutes`}
            actions={<span className="flex items-center gap-2"><Badge tone={k.status === "published" ? "leaf" : "pollen"}>{k.status}</Badge>
              {k.status === "draft" && k.editable && <ActionForm action={publishMaterialAction} submitLabel="Publish" variant="secondary" className="contents" hidden={{ kind: "kit", id: k.id }} />}</span>}>
            <ol className="list-decimal space-y-1 pl-5">{k.items.map((it, i) => <li key={i}>{it.prompt} <span className="text-sm text-ink-3">({it.minutes} min)</span></li>)}</ol>
          </Panel>
        ))}
        <Panel title="New kit" description="Pick questions from the bank in the order they should be asked.">
          <ActionForm action={createKitAction} submitLabel="Create draft kit" variant="secondary">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Name" htmlFor="k-name"><Input id="k-name" name="name" /></Field>
              <Field label="Department" htmlFor="k-dep"><Select id="k-dep" name="department_id">{scopeOptions}</Select></Field>
            </div>
            <fieldset>
              <legend className="font-semibold">Questions</legend>
              <ul className="mt-2 divide-y divide-line rounded-[var(--radius-control)] border border-line">
                {d.questions.map((q) => (
                  <li key={q.id} className="flex items-start gap-3 px-3 py-2">
                    <input type="checkbox" name="question_ids" value={q.id} id={`q-${q.id}`} className="mt-1 size-5 accent-[var(--color-leaf)]" />
                    <label htmlFor={`q-${q.id}`} className="flex-1">{q.prompt}<span className="block text-sm text-ink-3">{q.competency ?? "General"}{q.department && ` · ${q.department}`}</span></label>
                    <label className="flex items-center gap-1 text-sm text-ink-3"><input type="number" name={`minutes_${q.id}`} min={1} max={20} defaultValue={6} className="input-base w-16 min-h-9 py-1" aria-label="Minutes" />min</label>
                  </li>
                ))}
              </ul>
            </fieldset>
          </ActionForm>
        </Panel>
      </section>

      <section aria-labelledby="bank" className="space-y-4">
        <h2 id="bank" className="text-xl">Question bank</h2>
        <Panel title="Add a question">
          <ActionForm action={addBankQuestionAction} submitLabel="Add to bank" variant="secondary">
            <Field label="Question" htmlFor="prompt"><Textarea id="prompt" name="prompt" className="min-h-16" /></Field>
            <Field label="Guidance for interviewers" htmlFor="guidance" optional><Input id="guidance" name="guidance" placeholder="What a strong answer includes" /></Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Skill" htmlFor="competency_id"><Select id="competency_id" name="competency_id"><option value="">General</option>{d.competencies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
              <Field label="Department" htmlFor="q-dep"><Select id="q-dep" name="department_id">{scopeOptions}</Select></Field>
            </div>
          </ActionForm>
        </Panel>
      </section>
    </div>
  );
}
