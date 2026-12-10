import "server-only";
import type { Tx } from "@/lib/db/context";

export const STAGES = ["new", "screening", "screened_out", "interview", "deliberation", "decided"] as const;
export type Stage = (typeof STAGES)[number];

export const STAGE_LABEL: Record<Stage, string> = {
  new: "New",
  screening: "Screening",
  screened_out: "Not progressing",
  interview: "Interview",
  deliberation: "Deliberation",
  decided: "Decided",
};

export interface ApplicantRow {
  id: string;
  applicant_number: string | null;
  grade_level: string | null;
  contact_email: string;
  first_name: string;
  last_name: string;
  preferred_name: string | null;
  age_group: string;
  status: string;
  stage: Stage;
  submitted_at: Date | null;
  departments: string[];
  interview_at: Date | null;
  interview_status: string | null;
  scorecards_submitted: number;
  decision: string | null;
}

/** Row-level security limits these rows to what the signed-in staff member may see. */
export async function listApplicants(tx: Tx, f: { cycleId?: string; q?: string; department?: string; stage?: string; status?: string }): Promise<ApplicantRow[]> {
  const q = f.q?.trim() ? `%${f.q.trim().toLowerCase()}%` : null;
  return tx<ApplicantRow[]>`
    select a.id, a.applicant_number::text, p.grade_level, p.contact_email, p.first_name, p.last_name, p.preferred_name, p.age_group, a.status, a.stage, a.submitted_at,
      coalesce((select array_agg(d.name order by c.rank nulls last) from hub.application_choices c
                join hub.tracks t on t.id = c.track_id join hub.departments d on d.id = t.department_id
                where c.application_id = a.id), '{}') as departments,
      (select i.starts_at from hub.interviews i where i.application_id = a.id and i.status <> 'cancelled' order by i.starts_at desc limit 1) as interview_at,
      (select i.status from hub.interviews i where i.application_id = a.id and i.status <> 'cancelled' order by i.starts_at desc limit 1) as interview_status,
      (select count(*)::int from hub.scorecards s join hub.interviews i on i.id = s.interview_id where i.application_id = a.id and s.status = 'submitted') as scorecards_submitted,
      (select d.outcome from hub.decisions d where d.application_id = a.id) as decision
    from hub.applications a join hub.applicant_profiles p on p.user_id = a.applicant_user_id
    where a.chapter_id = hub.chapter()
      ${f.cycleId ? tx`and a.cycle_id = ${f.cycleId}` : tx``}
      ${f.stage ? tx`and a.stage = ${f.stage}` : tx``}
      ${f.status ? tx`and a.status = ${f.status}` : tx``}
      ${f.department ? tx`and exists (select 1 from hub.application_choices c join hub.tracks t on t.id = c.track_id where c.application_id = a.id and t.department_id = ${f.department})` : tx``}
      ${q ? tx`and (lower(p.first_name || ' ' || p.last_name) like ${q} or lower(coalesce(p.preferred_name, '')) like ${q} or lower(p.contact_email) like ${q}
                  or ('s2s-' || lpad(a.applicant_number::text, 4, '0')) like ${q})` : tx``}
    order by a.submitted_at desc nulls last, p.last_name`;
}

export async function getApplicantDetail(tx: Tx, applicationId: string) {
  const [app] = await tx<{
    id: string; cycle_id: string; status: string; stage: Stage; submitted_at: Date | null; withdrawn_at: Date | null; withdraw_reason: string | null;
    applicant_user_id: string; form_version_id: string; cycle_name: string; applicant_number: string | null; decision: string | null;
  }[]>`
    select a.id, a.cycle_id, a.status, a.stage, a.submitted_at, a.withdrawn_at, a.withdraw_reason, a.applicant_user_id, a.form_version_id, c.name as cycle_name,
           a.applicant_number::text, (select d.outcome from hub.decisions d where d.application_id = a.id) as decision
    from hub.applications a join hub.cycles c on c.id = a.cycle_id where a.id = ${applicationId}`;
  if (!app) return null;
  const [profile] = await tx<{
    first_name: string; last_name: string; preferred_name: string | null; pronouns: string | null; school: string | null; grade_level: string | null;
    age_group: string; contact_email: string; accommodation_requested: boolean; accommodation_summary: string | null;
  }[]>`select first_name, last_name, preferred_name, pronouns, school, grade_level, age_group, contact_email, accommodation_requested, accommodation_summary
       from hub.applicant_profiles where user_id = ${app.applicant_user_id}`;
  const choices = await tx<{ track_id: string; rank: number | null; department: string; department_id: string }[]>`
    select c.track_id, c.rank, d.name as department, d.id as department_id from hub.application_choices c
    join hub.tracks t on t.id = c.track_id join hub.departments d on d.id = t.department_id
    where c.application_id = ${applicationId} order by c.rank nulls last`;
  const answers = await applicationAnswers(tx, [applicationId]);
  const interviews = await tx<{ id: string; starts_at: Date; ends_at: Date; mode: string; status: string; department: string; panel: string[] }[]>`
    select i.id, i.starts_at, i.ends_at, i.mode, i.status, d.name as department,
           coalesce((select array_agg(sm.display_name order by ia.role) from hub.interview_assignments ia join hub.staff_members sm on sm.id = ia.staff_member_id where ia.interview_id = i.id), '{}') as panel
    from hub.interviews i join hub.tracks t on t.id = i.track_id join hub.departments d on d.id = t.department_id
    where i.application_id = ${applicationId} order by i.starts_at desc`;
  const reviews = await tx<{ id: string; recommendation: string; note: string; reviewer: string; created_at: Date; department: string }[]>`
    select r.id, r.recommendation, r.note, sm.display_name as reviewer, r.created_at, d.name as department
    from hub.application_reviews r join hub.staff_members sm on sm.id = r.reviewer_staff_id
    join hub.tracks t on t.id = r.track_id join hub.departments d on d.id = t.department_id
    where r.application_id = ${applicationId} order by r.created_at`;
  const transitions = await tx<{ from_stage: string; to_stage: string; reason: string | null; created_at: Date }[]>`
    select from_stage, to_stage, reason, created_at from hub.stage_transitions where application_id = ${applicationId} order by created_at desc`;
  const [guardian] = await tx<{ s: string | null }[]>`select hub.guardian_status(${app.applicant_user_id}) as s`;
  const conflicts = await tx<{ id: string }[]>`select id from hub.conflict_declarations where application_id = ${applicationId} and staff_member_id = hub.my_staff_id()`;
  return { app, profile: profile!, choices, answers, interviews, reviews, transitions, guardian: guardian?.s ?? null, iDeclaredConflict: conflicts.length > 0 };
}

export interface AnswerRow {
  application_id: string;
  label: string;
  kind: string;
  value: unknown;
  /** The department section a question belongs to; null for the questions everyone answers. */
  department: string | null;
  department_id: string | null;
  position: number;
}

/**
 * Every question on each application's form that applies to it (the shared ones plus its departments'
 * sections), with the answer or null. Row-level security decides whose answers the viewer may read.
 */
export async function applicationAnswers(tx: Tx, applicationIds: string[], onlyDepartment?: string): Promise<AnswerRow[]> {
  if (applicationIds.length === 0) return [];
  return tx<AnswerRow[]>`
    select a.id as application_id, q.label, q.kind, ans.value, d.name as department, d.id as department_id, q.position
    from hub.applications a
    join hub.form_questions q on q.form_version_id = a.form_version_id
    left join hub.application_answers ans on ans.question_id = q.id and ans.application_id = a.id
    left join hub.tracks t on t.id = q.track_id left join hub.departments d on d.id = t.department_id
    where a.id = any(${applicationIds}::uuid[])
      and (q.track_id is null or (q.track_id in (select c.track_id from hub.application_choices c where c.application_id = a.id)
                                  ${onlyDepartment ? tx`and t.department_id = ${onlyDepartment}` : tx``}))
    order by a.id, q.track_id nulls first, q.position`;
}

export function answerText(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (Array.isArray(value)) return value.join(", ");
  if (value === "yes") return "Yes";
  if (value === "no") return "No";
  return String(value);
}

export function toCsv(rows: (string | number | null | undefined)[][]): string {
  return rows
    .map((r) => r.map((v) => {
      let s = v === null || v === undefined ? "" : String(v);
      if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // neutralize spreadsheet formula injection
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    }).join(","))
    .join("\n");
}
