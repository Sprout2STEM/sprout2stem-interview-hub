import "server-only";
import type { Tx } from "@/lib/db/context";

/** Operational report. Every number is a live count filtered by the viewer's row-level access. */
export async function cycleReport(tx: Tx, cycleId: string) {
  const byDepartment = await tx<{ department: string; first_choice: number; any_choice: number }[]>`
    select d.name as department,
           count(*) filter (where c.rank = 1 or c.rank is null)::int as first_choice, count(*)::int as any_choice
    from hub.application_choices c join hub.applications a on a.id = c.application_id
    join hub.tracks t on t.id = c.track_id join hub.departments d on d.id = t.department_id
    where a.cycle_id = ${cycleId} and a.status = 'submitted' group by d.name order by d.name`;
  const funnel = await tx<{ step: string; n: number }[]>`
    select step, n from (
      select 1 as o, 'Started' as step, count(*)::int as n from hub.applications where cycle_id = ${cycleId}
      union all select 2, 'Submitted', count(*)::int from hub.applications where cycle_id = ${cycleId} and status = 'submitted'
      union all select 3, 'Invited to interview', count(*)::int from hub.applications where cycle_id = ${cycleId} and status = 'submitted' and stage in ('interview', 'deliberation', 'decided')
      union all select 4, 'Interviewed', count(distinct application_id)::int from hub.interviews where cycle_id = ${cycleId} and status = 'completed'
      union all select 5, 'Decided', count(*)::int from hub.decisions where cycle_id = ${cycleId}
      union all select 6, 'Accepted', count(*)::int from hub.decisions where cycle_id = ${cycleId} and outcome = 'accept'
    ) x order by o`;
  const interviews = await tx<{ status: string; n: number }[]>`
    select status, count(*)::int as n from hub.interviews where cycle_id = ${cycleId} group by status order by status`;
  const workload = await tx<{ name: string; assigned: number; completed: number; submitted: number }[]>`
    select sm.display_name as name, count(ia.id)::int as assigned,
           count(*) filter (where i.status = 'completed')::int as completed,
           count(s.id) filter (where s.status = 'submitted')::int as submitted
    from hub.interview_assignments ia join hub.interviews i on i.id = ia.interview_id and i.cycle_id = ${cycleId} and i.status <> 'cancelled'
    join hub.staff_members sm on sm.id = ia.staff_member_id
    left join hub.scorecards s on s.interview_id = i.id and s.staff_member_id = ia.staff_member_id
    group by sm.display_name order by assigned desc, sm.display_name`;
  const outstanding = await tx<{ n: number }[]>`
    select count(*)::int as n from hub.interview_assignments ia join hub.interviews i on i.id = ia.interview_id
    where i.cycle_id = ${cycleId} and i.status = 'completed'
      and not exists (select 1 from hub.scorecards s where s.interview_id = i.id and s.staff_member_id = ia.staff_member_id and s.status = 'submitted')`;
  const decisions = await tx<{ outcome: string; released: number; total: number }[]>`
    select outcome, count(*) filter (where released_at is not null)::int as released, count(*)::int as total
    from hub.decisions where cycle_id = ${cycleId} group by outcome order by outcome`;
  return { byDepartment, funnel, interviews, workload, outstanding: outstanding[0]?.n ?? 0, decisions };
}
