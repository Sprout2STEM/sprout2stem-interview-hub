import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  addQuestionAction, addTrackAction, approveCycleAction, deleteQuestionAction, newFormVersionAction,
  publishFormAction, setStatusAction, updateCycleAction, updateQuestionAction,
} from "../actions";
import { CycleFields } from "../cycle-fields";
import { ActionForm } from "@/components/action-form";
import { Alert, Badge, Checkbox, Field, Input, PageHeader, Panel, Select, Table, Textarea, td, th } from "@/components/ui";
import { hasRole, requireStaff } from "@/lib/auth/viewer";
import { withStaff } from "@/lib/db/context";
import { formatDateTime, toLocalInputValue } from "@/lib/format";

export const metadata: Metadata = { title: "Cycle" };
export const dynamic = "force-dynamic";

const STATUSES = ["draft", "open", "reviewing", "interviewing", "deliberating", "decided", "archived"] as const;
const KINDS = [
  ["long_text", "Paragraph"], ["short_text", "Short answer"], ["single_choice", "Choose one"],
  ["multi_choice", "Choose several"], ["yes_no", "Yes / no"], ["url", "Link"],
] as const;

export default async function CycleDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await requireStaff({ roles: ["president", "coordinator", "department_lead"] });
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const d = await withStaff(viewer.userId, async (tx) => {
    const [cycle] = await tx<{
      id: string; name: string; description: string; status: string; opens_at: Date | null; closes_at: Date | null;
      interviews_start: Date | null; interviews_end: Date | null; decision_release_at: Date | null; max_department_choices: number;
      choices_ranked: boolean; interview_structure: string; screening_enabled: boolean; min_interviewers: number; interview_minutes: number;
      reschedule_limit: number; reschedule_cutoff_hours: number; approved_at: Date | null; hear_back_note: string;
    }[]>`select * from hub.cycles where id = ${id}`;
    if (!cycle) return null;
    const [chapter] = await tx<{ timezone: string; mode: string | null; approved: boolean | null }[]>`
      select c.timezone,
             (select value #>> '{}' from hub.platform_settings where chapter_id = c.id and key = 'data_mode') as mode,
             (select (value ->> 'approved')::boolean from hub.platform_settings where chapter_id = c.id and key = 'adviser_launch_approval') as approved
      from hub.chapters c where c.id = hub.chapter()`;
    const tracks = await tx<{ id: string; department: string; department_id: string; description: string; capacity: number | null; kit: string | null; rubric: string | null; applicants: number }[]>`
      select t.id, d.name as department, d.id as department_id, t.description, t.capacity, k.name as kit, r.name as rubric,
             (select count(*)::int from hub.application_choices c join hub.applications a on a.id = c.application_id where c.track_id = t.id and a.status = 'submitted') as applicants
      from hub.tracks t join hub.departments d on d.id = t.department_id left join hub.kits k on k.id = t.kit_id left join hub.rubrics r on r.id = t.rubric_id
      where t.cycle_id = ${id} order by d.name`;
    const departments = await tx<{ id: string; name: string }[]>`
      select id, name from hub.departments where chapter_id = hub.chapter() and active and hub.can_edit_material(id) order by name`;
    const kits = await tx<{ id: string; name: string; department_id: string | null }[]>`select id, name, department_id from hub.kits where chapter_id = hub.chapter() and status = 'published' order by name`;
    const rubrics = await tx<{ id: string; name: string; department_id: string | null }[]>`select id, name, department_id from hub.rubrics where chapter_id = hub.chapter() and status = 'published' order by name`;
    const versions = await tx<{ id: string; version: number; status: string; published_at: Date | null; applications: number }[]>`
      select fv.id, fv.version, fv.status, fv.published_at, (select count(*)::int from hub.applications a where a.form_version_id = fv.id) as applications
      from hub.form_versions fv where fv.cycle_id = ${id} order by fv.version desc`;
    const editing = versions.find((v) => v.status === "draft") ?? versions.find((v) => v.status === "published");
    const questions = editing ? await tx<{ id: string; position: number; kind: string; label: string; help_text: string; required: boolean; options: string[]; max_length: number | null; department: string | null; track_id: string | null }[]>`
      select q.id, q.position, q.kind, q.label, q.help_text, q.required, q.options, q.max_length, d.name as department, q.track_id
      from hub.form_questions q left join hub.tracks t on t.id = q.track_id left join hub.departments d on d.id = t.department_id
      where q.form_version_id = ${editing.id} order by q.track_id nulls first, q.position` : [];
    return { cycle, chapter: chapter!, tracks, departments, kits, rubrics, versions, editing, questions };
  });
  if (!d) notFound();
  const { cycle, chapter } = d;
  const tz = chapter.timezone;
  const manager = hasRole(viewer, "president", "coordinator");
  const draft = d.editing?.status === "draft" ? d.editing : null;
  const published = d.versions.find((v) => v.status === "published");
  const nextPosition = (d.questions.at(-1)?.position ?? 0) + 1;
  const syntheticMode = (chapter.mode ?? "synthetic") === "synthetic";

  return (
    <div className="space-y-6">
      <PageHeader title={cycle.name} back={{ href: "/hub/cycles", label: "Cycles" }}
        description={<span className="flex flex-wrap items-center gap-2"><Badge tone={cycle.status === "open" ? "leaf" : "neutral"}>{cycle.status}</Badge>
          {cycle.approved_at ? <span className="text-ink-3">Approved {formatDateTime(cycle.approved_at, tz)}</span> : <Badge tone="pollen">Waiting for President approval</Badge>}</span>} />

      {syntheticMode
        ? <Alert tone="warning" title="Synthetic-data mode">This Hub is in demonstration mode. Cycles can open for testing, but real applicants must not use it until an adult adviser&apos;s approval is recorded under Privacy and launch.</Alert>
        : !chapter.approved && <Alert tone="danger" title="Launch blocked">Real-data mode is on, but no adult adviser approval is recorded. Cycles can&apos;t open.</Alert>}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="space-y-6">
          <Panel title="Department tracks" description="Each recruiting department needs a published interview kit and rubric.">
            {d.tracks.length === 0 ? <p className="mb-4 text-ink-3">No departments are recruiting in this cycle yet.</p> : (
              <div className="mb-5">
                <Table caption="Tracks">
                  <thead><tr><th className={th}>Department</th><th className={th}>Kit</th><th className={th}>Rubric</th><th className={th}>Places</th><th className={th}>Applicants</th></tr></thead>
                  <tbody>{d.tracks.map((t) => (
                    <tr key={t.id}>
                      <td className={td}><span className="font-semibold">{t.department}</span></td>
                      <td className={td}>{t.kit ?? <Badge tone="danger">Missing</Badge>}</td>
                      <td className={td}>{t.rubric ?? <Badge tone="danger">Missing</Badge>}</td>
                      <td className={td}>{t.capacity ?? "—"}</td>
                      <td className={td}>{t.applicants}</td>
                    </tr>
                  ))}</tbody>
                </Table>
              </div>
            )}
            {d.departments.length > 0 && (
              <details>
                <summary className="cursor-pointer font-semibold">Add or update a department track</summary>
                <div className="mt-4">
                  <ActionForm action={addTrackAction} submitLabel="Save track" variant="secondary" hidden={{ cycle_id: cycle.id }}>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Field label="Department" htmlFor="department_id"><Select id="department_id" name="department_id">{d.departments.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select></Field>
                      <Field label="Places" htmlFor="capacity" optional><Input id="capacity" name="capacity" type="number" min={0} /></Field>
                      <Field label="Interview kit" htmlFor="kit_id"><Select id="kit_id" name="kit_id"><option value="">—</option>{d.kits.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</Select></Field>
                      <Field label="Rubric" htmlFor="rubric_id"><Select id="rubric_id" name="rubric_id"><option value="">—</option>{d.rubrics.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select></Field>
                    </div>
                    <Field label="Description for applicants" htmlFor="track-desc" optional><Textarea id="track-desc" name="description" className="min-h-16" /></Field>
                  </ActionForm>
                </div>
              </details>
            )}
          </Panel>

          <div id="application-form" className="scroll-mt-6" />
          <Panel title="Application form" description={published ? `Version ${published.version} is live${published.applications ? ` · ${published.applications} applications use it` : ""}. Published versions never change; edits go into a new draft.` : "No version is published yet."}
            actions={manager && !draft && published && <ActionForm action={newFormVersionAction} submitLabel="Start a new draft" variant="secondary" className="contents" hidden={{ cycle_id: cycle.id }} />}>
            {d.questions.length === 0 ? <p className="mb-4 text-ink-3">No questions yet.</p> : (
              <ol className="mb-5 divide-y divide-line">
                {d.questions.map((q) => (
                  <li key={q.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <p className="font-semibold">{q.position}. {q.label}{!q.required && <span className="ml-2 font-normal text-ink-3">optional</span>}</p>
                      <p className="text-sm text-ink-3">{KINDS.find(([k]) => k === q.kind)?.[1]} · {q.department ? `${q.department} applicants only` : "Everyone"}{q.options.length > 0 && ` · ${q.options.join(", ")}`}</p>
                    </div>
                    {draft && <ActionForm action={deleteQuestionAction} submitLabel="Remove" variant="quiet" className="contents" hidden={{ cycle_id: cycle.id, id: q.id }} />}
                    {draft && (
                      <details className="w-full">
                        <summary className="cursor-pointer text-sm font-semibold text-sky">Edit this question</summary>
                        <div className="mt-3">
                          <ActionForm action={updateQuestionAction} submitLabel="Save question" variant="secondary" hidden={{ cycle_id: cycle.id, id: q.id }}>
                            <Field label="Question" htmlFor={`label-${q.id}`}><Input id={`label-${q.id}`} name="label" defaultValue={q.label} /></Field>
                            <div className="grid gap-3 sm:grid-cols-3">
                              <Field label="Answer type" htmlFor={`kind-${q.id}`}><Select id={`kind-${q.id}`} name="kind" defaultValue={q.kind}>{KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
                              <Field label="Who sees it" htmlFor={`track-${q.id}`}><Select id={`track-${q.id}`} name="track_id" defaultValue={q.track_id ?? ""}><option value="">Everyone</option>{d.tracks.map((t) => <option key={t.id} value={t.id}>{t.department} applicants</option>)}</Select></Field>
                              <Field label="Position" htmlFor={`pos-${q.id}`}><Input id={`pos-${q.id}`} name="position" type="number" min={1} defaultValue={q.position} /></Field>
                            </div>
                            <Field label="Help text" htmlFor={`help-${q.id}`} optional><Input id={`help-${q.id}`} name="help_text" defaultValue={q.help_text} /></Field>
                            <div className="grid gap-3 sm:grid-cols-2">
                              <Field label="Options" htmlFor={`opts-${q.id}`} hint="For choice questions: one per line." optional><Textarea id={`opts-${q.id}`} name="options" className="min-h-20" defaultValue={q.options.join("\n")} /></Field>
                              <Field label="Character limit" htmlFor={`max-${q.id}`} optional><Input id={`max-${q.id}`} name="max_length" type="number" min={1} max={10000} defaultValue={q.max_length ?? ""} /></Field>
                            </div>
                            <Checkbox name="required" defaultChecked={q.required} label="Required" />
                          </ActionForm>
                        </div>
                      </details>
                    )}
                  </li>
                ))}
              </ol>
            )}
            {draft ? (
              <div className="space-y-5 border-t border-line pt-4">
                <p className="font-semibold">Draft version {draft.version}</p>
                <ActionForm action={addQuestionAction} submitLabel="Add question" variant="secondary" hidden={{ cycle_id: cycle.id, form_version_id: draft.id }}>
                  <Field label="Question" htmlFor="label"><Input id="label" name="label" /></Field>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <Field label="Answer type" htmlFor="kind"><Select id="kind" name="kind">{KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
                    <Field label="Who sees it" htmlFor="track_id"><Select id="track_id" name="track_id"><option value="">Everyone</option>{d.tracks.map((t) => <option key={t.id} value={t.id}>{t.department} applicants</option>)}</Select></Field>
                    <Field label="Position" htmlFor="position"><Input id="position" name="position" type="number" min={1} defaultValue={nextPosition} /></Field>
                  </div>
                  <Field label="Help text" htmlFor="help_text" optional><Input id="help_text" name="help_text" /></Field>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Options" htmlFor="options" hint="For choice questions: one per line." optional><Textarea id="options" name="options" className="min-h-20" /></Field>
                    <Field label="Character limit" htmlFor="max_length" optional><Input id="max_length" name="max_length" type="number" min={1} max={10000} /></Field>
                  </div>
                  <Checkbox name="required" defaultChecked label="Required" />
                </ActionForm>
                {manager && (
                  <ActionForm action={publishFormAction} submitLabel={`Publish version ${draft.version}`} hidden={{ cycle_id: cycle.id, form_version_id: draft.id }}>
                    <p className="text-sm text-ink-3">Publishing replaces the live form for new applications. Applications already started keep their version.</p>
                  </ActionForm>
                )}
              </div>
            ) : !published && manager && <ActionForm action={newFormVersionAction} submitLabel="Create the first draft" hidden={{ cycle_id: cycle.id }} />}
          </Panel>

          {manager && (
            <Panel title="Settings">
              <ActionForm action={updateCycleAction} submitLabel="Save settings" hidden={{ cycle_id: cycle.id }}>
                <CycleFields v={{
                  ...cycle,
                  opens_at: toLocalInputValue(cycle.opens_at, tz), closes_at: toLocalInputValue(cycle.closes_at, tz),
                  interviews_start: toLocalInputValue(cycle.interviews_start, tz), interviews_end: toLocalInputValue(cycle.interviews_end, tz),
                  decision_release_at: toLocalInputValue(cycle.decision_release_at, tz),
                }} />
              </ActionForm>
            </Panel>
          )}
        </div>

        <div className="space-y-6">
          {hasRole(viewer, "president") && !cycle.approved_at && (
            <Panel title="Approve this cycle" description="Check the dates, departments, form and kits first. A cycle can't open until you approve it.">
              <ActionForm action={approveCycleAction} submitLabel="Approve cycle" hidden={{ cycle_id: cycle.id }} />
            </Panel>
          )}
          {manager && (
            <Panel title="Status" description="Opening needs President approval, a published form and at least one department.">
              <ActionForm action={setStatusAction} submitLabel="Update status" variant="secondary" hidden={{ cycle_id: cycle.id }}>
                <Field label="Status" htmlFor="status">
                  <Select id="status" name="status" defaultValue={cycle.status}>{STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}</Select>
                </Field>
              </ActionForm>
            </Panel>
          )}
          <Panel title="At a glance">
            <dl className="space-y-2 text-sm">
              <div><dt className="text-ink-3">Applications</dt><dd>{formatDateTime(cycle.opens_at, tz)} → {formatDateTime(cycle.closes_at, tz)}</dd></div>
              <div><dt className="text-ink-3">Interviews</dt><dd>{formatDateTime(cycle.interviews_start, tz)} → {formatDateTime(cycle.interviews_end, tz)}</dd></div>
              <div><dt className="text-ink-3">Decisions</dt><dd>{formatDateTime(cycle.decision_release_at, tz)}</dd></div>
              <div><dt className="text-ink-3">Structure</dt><dd>Up to {cycle.max_department_choices} {cycle.choices_ranked ? "ranked " : ""}departments · {cycle.interview_structure === "combined" ? "one combined interview" : "one interview per department"} · {cycle.min_interviewers} interviewers per panel</dd></div>
            </dl>
          </Panel>
        </div>
      </div>
    </div>
  );
}
