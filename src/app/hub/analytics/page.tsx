import type { Metadata } from "next";
import { EmptyState, LinkButton, PageHeader, Panel, Table, td, th } from "@/components/ui";
import { requireStaff } from "@/lib/auth/viewer";
import { withStaff } from "@/lib/db/context";
import { cycleReport } from "@/lib/staff/reports";

export const metadata: Metadata = { title: "Reports" };
export const dynamic = "force-dynamic";

export default async function ReportsPage() {
  const viewer = await requireStaff({ roles: ["president", "coordinator", "department_lead"] });
  const d = await withStaff(viewer.userId, async (tx) => {
    const [cycle] = await tx<{ id: string; name: string }[]>`select id, name from hub.cycles where chapter_id = hub.chapter() and status <> 'draft' order by created_at desc limit 1`;
    return cycle ? { cycle, r: await cycleReport(tx, cycle.id) } : null;
  });
  if (!d) return <div><PageHeader title="Reports" /><EmptyState title="No active cycle yet" /></div>;
  const { r } = d;
  const top = Math.max(1, ...r.funnel.map((f) => f.n));
  return (
    <div className="space-y-6">
      <PageHeader title="Reports" description={`${d.cycle.name}. Counts reflect only the records your role can see.`}
        actions={<LinkButton href={`/hub/analytics/export?cycle=${d.cycle.id}`} variant="secondary" prefetch={false}>Download CSV</LinkButton>} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Recruitment funnel">
          <ul className="space-y-2.5">
            {r.funnel.map((f) => (
              <li key={f.step}>
                <div className="flex justify-between text-sm"><span>{f.step}</span><span className="font-semibold">{f.n}</span></div>
                <div className="mt-1 h-2.5 rounded-full bg-sunken"><div className="h-full rounded-full bg-leaf" style={{ width: `${(f.n / top) * 100}%` }} /></div>
              </li>
            ))}
          </ul>
        </Panel>
        <Panel title="Applications by department">
          {r.byDepartment.length === 0 ? <p className="text-ink-3">No submitted applications yet.</p> : (
            <Table caption="Applications by department"><thead><tr><th className={th}>Department</th><th className={th}>First choice</th><th className={th}>Any choice</th></tr></thead>
              <tbody>{r.byDepartment.map((x) => <tr key={x.department}><td className={td}>{x.department}</td><td className={td}>{x.first_choice}</td><td className={td}>{x.any_choice}</td></tr>)}</tbody></Table>
          )}
        </Panel>
        <Panel title="Interviews">
          <dl className="grid grid-cols-2 gap-3">
            {["scheduled", "in_progress", "completed", "no_show", "cancelled"].map((s) => (
              <div key={s} className="rounded-[var(--radius-control)] bg-sunken px-3 py-2"><dt className="text-sm text-ink-3">{s.replace("_", " ")}</dt><dd className="text-xl font-bold">{r.interviews.find((x) => x.status === s)?.n ?? 0}</dd></div>
            ))}
            <div className="rounded-[var(--radius-control)] bg-pollen-tint px-3 py-2"><dt className="text-sm text-warn">Scorecards outstanding</dt><dd className="text-xl font-bold">{r.outstanding}</dd></div>
          </dl>
        </Panel>
        <Panel title="Decisions">
          {r.decisions.length === 0 ? <p className="text-ink-3">No decisions yet.</p> : (
            <Table caption="Decisions"><thead><tr><th className={th}>Outcome</th><th className={th}>Finalized</th><th className={th}>Released</th></tr></thead>
              <tbody>{r.decisions.map((x) => <tr key={x.outcome}><td className={td}>{x.outcome}</td><td className={td}>{x.total}</td><td className={td}>{x.released}</td></tr>)}</tbody></Table>
          )}
        </Panel>
      </div>
      <Panel title="Interviewer workload">
        {r.workload.length === 0 ? <p className="text-ink-3">No assignments yet.</p> : (
          <Table caption="Interviewer workload"><thead><tr><th className={th}>Interviewer</th><th className={th}>Assigned</th><th className={th}>Completed</th><th className={th}>Scorecards submitted</th></tr></thead>
            <tbody>{r.workload.map((w) => <tr key={w.name}><td className={td}>{w.name}</td><td className={td}>{w.assigned}</td><td className={td}>{w.completed}</td><td className={td}>{w.submitted}</td></tr>)}</tbody></Table>
        )}
      </Panel>
      <p className="text-sm text-ink-3">Comparing cycles becomes available once there are two completed cycles.</p>
    </div>
  );
}
