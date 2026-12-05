import "server-only";
import type { Tx } from "@/lib/db/context";
import type { Criterion, Scorecard } from "./interviews";

export interface DeliberationRow {
  id: string;
  applicant: string;
  stage: string;
  departments: string[];
  interviews_done: number;
  scorecards: number;
  expected: number;
  yes: number;
  no: number;
  proposals: number;
  decision: string | null;
  released: boolean;
}

export async function deliberationList(tx: Tx, cycleId: string): Promise<DeliberationRow[]> {
  return tx<DeliberationRow[]>`
    select a.id, coalesce(p.preferred_name, p.first_name) || ' ' || p.last_name as applicant, a.stage,
      coalesce((select array_agg(d.name order by c.rank nulls last) from hub.application_choices c join hub.tracks t on t.id = c.track_id
                join hub.departments d on d.id = t.department_id where c.application_id = a.id), '{}') as departments,
      (select count(*)::int from hub.interviews i where i.application_id = a.id and i.status = 'completed') as interviews_done,
      (select count(*)::int from hub.scorecards s join hub.interviews i on i.id = s.interview_id where i.application_id = a.id and s.status = 'submitted') as scorecards,
      (select count(*)::int from hub.interview_assignments ia join hub.interviews i on i.id = ia.interview_id where i.application_id = a.id and i.status = 'completed') as expected,
      (select count(*)::int from hub.scorecards s join hub.interviews i on i.id = s.interview_id where i.application_id = a.id and s.status = 'submitted' and s.recommendation in ('yes', 'strong_yes')) as yes,
      (select count(*)::int from hub.scorecards s join hub.interviews i on i.id = s.interview_id where i.application_id = a.id and s.status = 'submitted' and s.recommendation in ('no', 'strong_no')) as no,
      (select count(*)::int from hub.decision_proposals dp where dp.application_id = a.id) as proposals,
      (select d.outcome from hub.decisions d where d.application_id = a.id) as decision,
      coalesce((select d.released_at is not null from hub.decisions d where d.application_id = a.id), false) as released
    from hub.applications a join hub.applicant_profiles p on p.user_id = a.applicant_user_id
    where a.cycle_id = ${cycleId} and a.status = 'submitted' and a.stage in ('interview', 'deliberation', 'decided')
    order by a.stage desc, p.last_name`;
}

export async function deliberationDetail(tx: Tx, applicationId: string) {
  const [app] = await tx<{ id: string; cycle_id: string; stage: string; applicant: string; status: string }[]>`
    select a.id, a.cycle_id, a.stage, a.status, coalesce(p.preferred_name, p.first_name) || ' ' || p.last_name as applicant
    from hub.applications a join hub.applicant_profiles p on p.user_id = a.applicant_user_id where a.id = ${applicationId}`;
  if (!app) return null;
  const [access] = await tx<{ ok: boolean; conflicted: boolean }[]>`select hub.can_see_evaluations(${applicationId}) as ok, hub.is_conflicted(${applicationId}) as conflicted`;
  const choices = await tx<{ track_id: string; department: string; department_id: string; rank: number | null }[]>`
    select c.track_id, d.name as department, d.id as department_id, c.rank from hub.application_choices c
    join hub.tracks t on t.id = c.track_id join hub.departments d on d.id = t.department_id where c.application_id = ${applicationId} order by c.rank nulls last`;
  const interviews = await tx<{ id: string; starts_at: Date; status: string; rubric_id: string | null; department: string }[]>`
    select i.id, i.starts_at, i.status, i.rubric_id, d.name as department from hub.interviews i
    join hub.tracks t on t.id = i.track_id join hub.departments d on d.id = t.department_id
    where i.application_id = ${applicationId} and i.status in ('completed', 'no_show', 'in_progress') order by i.starts_at`;
  const groups: { interview: (typeof interviews)[number]; criteria: Criterion[]; cards: Scorecard[]; panelNotes: { author: string; body: string }[] }[] = [];
  for (const iv of interviews) {
    const criteria = iv.rubric_id ? await tx<Criterion[]>`
      select rc.id, rc.name, rc.description, rc.position,
             coalesce((select json_agg(json_build_object('level', rl.level, 'descriptor', rl.descriptor) order by rl.level) from hub.rubric_levels rl where rl.criterion_id = rc.id), '[]') as levels
      from hub.rubric_criteria rc where rc.rubric_id = ${iv.rubric_id} order by rc.position` : [];
    const cards = await tx<Omit<Scorecard, "scores">[]>`
      select s.id, s.staff_member_id, sm.display_name as author, s.status, s.recommendation, s.summary, s.submitted_at
      from hub.scorecards s join hub.staff_members sm on sm.id = s.staff_member_id where s.interview_id = ${iv.id} and s.status = 'submitted'`;
    const scores = cards.length ? await tx<{ scorecard_id: string; criterion_id: string; score: number | null; evidence: string }[]>`
      select scorecard_id, criterion_id, score, evidence from hub.criterion_scores where scorecard_id = any(${cards.map((c) => c.id)}::uuid[])` : [];
    const panelNotes = await tx<{ author: string; body: string }[]>`
      select sm.display_name as author, n.body from hub.interview_notes n join hub.staff_members sm on sm.id = n.author_staff_id
      where n.interview_id = ${iv.id} and n.visibility = 'panel' and length(trim(n.body)) > 0`;
    groups.push({ interview: iv, criteria, cards: cards.map((c) => ({ ...c, scores: scores.filter((s) => s.scorecard_id === c.id) })), panelNotes });
  }
  const reviews = await tx<{ reviewer: string; recommendation: string; note: string; department: string }[]>`
    select sm.display_name as reviewer, r.recommendation, r.note, d.name as department from hub.application_reviews r
    join hub.staff_members sm on sm.id = r.reviewer_staff_id join hub.tracks t on t.id = r.track_id join hub.departments d on d.id = t.department_id
    where r.application_id = ${applicationId}`;
  const entries = await tx<{ summary: string; participants: string; author: string; created_at: Date }[]>`
    select e.summary, e.participants, sm.display_name as author, e.created_at from hub.deliberation_entries e
    join hub.staff_members sm on sm.id = e.author_staff_id where e.application_id = ${applicationId} order by e.created_at`;
  const proposals = await tx<{ outcome: string; rationale: string; department: string | null; author: string; created_at: Date }[]>`
    select dp.outcome, dp.rationale, d.name as department, sm.display_name as author, dp.created_at from hub.decision_proposals dp
    join hub.staff_members sm on sm.id = dp.proposed_by_staff_id left join hub.tracks t on t.id = dp.track_id left join hub.departments d on d.id = t.department_id
    where dp.application_id = ${applicationId} order by dp.created_at`;
  const [decision] = await tx<{ id: string; outcome: string; track_id: string | null; waitlist_rank: number | null; released_at: Date | null; version: number; finalized_at: Date }[]>`
    select id, outcome, track_id, waitlist_rank, released_at, version, finalized_at from hub.decisions where application_id = ${applicationId}`;
  const [rationale] = decision ? await tx<{ rationale: string }[]>`select rationale from hub.decision_rationales where decision_id = ${decision.id}` : [];
  const changes = decision ? await tx<{ before: { outcome: string }; after: { outcome: string }; reason: string; created_at: Date }[]>`
    select before, after, reason, created_at from hub.decision_changes where decision_id = ${decision.id} order by created_at` : [];
  return { app, canSee: !!access?.ok, conflicted: !!access?.conflicted, choices, groups, reviews, entries, proposals, decision: decision ?? null, rationale: rationale?.rationale ?? null, changes };
}
