import "server-only";
import type { Tx } from "@/lib/db/context";

export interface MyInterview {
  id: string;
  starts_at: Date;
  ends_at: Date;
  mode: string;
  status: string;
  role: string;
  applicant: string;
  department: string;
  my_scorecard: string | null;
  location: string | null;
}

export async function myInterviews(tx: Tx): Promise<MyInterview[]> {
  return tx<MyInterview[]>`
    select i.id, i.starts_at, i.ends_at, i.mode, i.status, ia.role,
           coalesce(p.preferred_name, p.first_name) || ' ' || p.last_name as applicant, d.name as department,
           (select s.status from hub.scorecards s where s.interview_id = i.id and s.staff_member_id = hub.my_staff_id()) as my_scorecard,
           l.name as location
    from hub.interview_assignments ia
    join hub.interviews i on i.id = ia.interview_id
    join hub.applications a on a.id = i.application_id
    join hub.applicant_profiles p on p.user_id = a.applicant_user_id
    join hub.tracks t on t.id = i.track_id join hub.departments d on d.id = t.department_id
    left join hub.locations l on l.id = i.location_id
    where ia.staff_member_id = hub.my_staff_id() and i.status <> 'cancelled'
    order by i.starts_at`;
}

export interface Criterion { id: string; name: string; description: string; position: number; levels: { level: number; descriptor: string }[] }
export interface Score { criterion_id: string; score: number | null; evidence: string }
export interface Scorecard { id: string; staff_member_id: string; author: string; status: string; recommendation: string | null; summary: string; submitted_at: Date | null; scores: Score[] }

export async function interviewDetail(tx: Tx, id: string) {
  const [iv] = await tx<{
    id: string; application_id: string; cycle_id: string; starts_at: Date; ends_at: Date; mode: string; status: string; kit_id: string | null; rubric_id: string | null;
    meeting_url_enc: string | null; department: string; department_id: string; applicant: string; age_group: string; accommodation_summary: string | null;
    applicant_user_id: string; location: string | null; location_details: string | null; min_interviewers: number; scorecard_due_hours: number;
  }[]>`
    select i.id, i.application_id, i.cycle_id, i.starts_at, i.ends_at, i.mode, i.status, i.kit_id, i.rubric_id, i.meeting_url_enc,
           d.name as department, d.id as department_id,
           coalesce(p.preferred_name, p.first_name) || ' ' || p.last_name as applicant, p.age_group, p.accommodation_summary, p.user_id as applicant_user_id,
           l.name as location, l.details as location_details, c.min_interviewers, c.scorecard_due_hours
    from hub.interviews i
    join hub.applications a on a.id = i.application_id
    join hub.applicant_profiles p on p.user_id = a.applicant_user_id
    join hub.tracks t on t.id = i.track_id join hub.departments d on d.id = t.department_id
    join hub.cycles c on c.id = i.cycle_id
    left join hub.locations l on l.id = i.location_id
    where i.id = ${id}`;
  if (!iv) return null;

  const [assigned] = await tx<{ ok: boolean }[]>`select hub.is_assigned(${id}) as ok`;
  const panel = await tx<{ staff_member_id: string; name: string; role: string; present: boolean }[]>`
    select ia.staff_member_id, sm.display_name as name, ia.role,
           exists (select 1 from hub.room_presence rp where rp.interview_id = ia.interview_id and rp.user_id = sm.user_id
                   and rp.role = 'interviewer' and rp.status = 'present' and rp.last_seen_at > now() - interval '45 seconds') as present
    from hub.interview_assignments ia join hub.staff_members sm on sm.id = ia.staff_member_id
    where ia.interview_id = ${id} order by ia.role, sm.display_name`;
  const kit = iv.kit_id ? await tx<{ position: number; minutes: number; prompt: string; guidance: string; competency: string | null }[]>`
    select ki.position, ki.minutes, q.prompt, q.guidance, c.name as competency
    from hub.kit_items ki join hub.questions q on q.id = ki.question_id left join hub.competencies c on c.id = q.competency_id
    where ki.kit_id = ${iv.kit_id} order by ki.position` : [];
  const criteria = iv.rubric_id ? await tx<Criterion[]>`
    select rc.id, rc.name, rc.description, rc.position,
           coalesce((select json_agg(json_build_object('level', rl.level, 'descriptor', rl.descriptor) order by rl.level) from hub.rubric_levels rl where rl.criterion_id = rc.id), '[]') as levels
    from hub.rubric_criteria rc where rc.rubric_id = ${iv.rubric_id} order by rc.position` : [];
  const cards = await tx<Omit<Scorecard, "scores">[]>`
    select s.id, s.staff_member_id, sm.display_name as author, s.status, s.recommendation, s.summary, s.submitted_at
    from hub.scorecards s join hub.staff_members sm on sm.id = s.staff_member_id where s.interview_id = ${id}`;
  const scores = cards.length ? await tx<(Score & { scorecard_id: string })[]>`
    select scorecard_id, criterion_id, score, evidence from hub.criterion_scores where scorecard_id = any(${cards.map((c) => c.id)}::uuid[])` : [];
  const scorecards: Scorecard[] = cards.map((c) => ({ ...c, scores: scores.filter((s) => s.scorecard_id === c.id) }));
  const [me] = await tx<{ id: string | null }[]>`select hub.my_staff_id() as id`;
  const notes = await tx<{ id: string; author_staff_id: string; author: string; visibility: string; body: string; updated_at: Date }[]>`
    select n.id, n.author_staff_id, sm.display_name as author, n.visibility, n.body, n.updated_at
    from hub.interview_notes n join hub.staff_members sm on sm.id = n.author_staff_id where n.interview_id = ${id}`;
  const amendments = await tx<{ scorecard_id: string; reason: string; created_at: Date }[]>`
    select scorecard_id, reason, created_at from hub.scorecard_amendments
    where scorecard_id = any(${cards.map((c) => c.id)}::uuid[]) order by created_at`;
  const attendance = await tx<{ subject: string; event: string; created_at: Date }[]>`
    select subject, event, created_at from hub.attendance_events where interview_id = ${id} order by created_at desc limit 20`;
  const [guardian] = await tx<{ s: string | null }[]>`select hub.guardian_status(${iv.applicant_user_id}) as s`;

  return {
    iv, assigned: !!assigned?.ok, panel, kit, criteria, scorecards, myStaffId: me?.id ?? null,
    mine: scorecards.find((s) => s.staff_member_id === me?.id) ?? null, notes, amendments, attendance, guardian: guardian?.s ?? null,
  };
}

/** Flags criteria where submitted scores differ by 2 or more, and split recommendations. */
export function disagreements(cards: Scorecard[], criteria: Criterion[]): { criterion: string; spread: number }[] {
  const submitted = cards.filter((c) => c.status === "submitted");
  const out: { criterion: string; spread: number }[] = [];
  for (const cr of criteria) {
    const vals = submitted.map((c) => c.scores.find((s) => s.criterion_id === cr.id)?.score).filter((v): v is number => typeof v === "number");
    if (vals.length >= 2) {
      const spread = Math.max(...vals) - Math.min(...vals);
      if (spread >= 2) out.push({ criterion: cr.name, spread });
    }
  }
  return out;
}

export function splitRecommendation(cards: Scorecard[]): boolean {
  const recs = cards.filter((c) => c.status === "submitted" && c.recommendation).map((c) => c.recommendation!.endsWith("yes"));
  return recs.includes(true) && recs.includes(false);
}

export const RECOMMENDATION_LABEL: Record<string, string> = { strong_yes: "Strong yes", yes: "Yes", no: "No", strong_no: "Strong no" };
