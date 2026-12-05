import type { Metadata } from "next";
import Link from "next/link";
import { StageBadge } from "@/components/stage-badge";
import { Badge, EmptyState, PageHeader, Table, td, th } from "@/components/ui";
import { requireStaff } from "@/lib/auth/viewer";
import { withStaff } from "@/lib/db/context";
import { deliberationList } from "@/lib/staff/deliberation";

export const metadata: Metadata = { title: "Deliberation" };
export const dynamic = "force-dynamic";

export default async function DeliberationPage() {
  const viewer = await requireStaff({ roles: ["president", "department_lead", "coordinator"] });
  const data = await withStaff(viewer.userId, async (tx) => {
    const [cycle] = await tx<{ id: string; name: string }[]>`select id, name from hub.cycles where chapter_id = hub.chapter() and status <> 'draft' order by created_at desc limit 1`;
    return cycle ? { cycle, rows: await deliberationList(tx, cycle.id) } : null;
  });
  if (!data) return <div><PageHeader title="Deliberation" /><EmptyState title="No active cycle" /></div>;
  return (
    <div>
      <PageHeader title="Deliberation" description={`${data.cycle.name}. Review the evidence, record the discussion, propose and finalize decisions. Scores you can see depend on your role.`} />
      {data.rows.length === 0 ? <EmptyState title="Nobody is ready for deliberation yet">Applicants appear here once they reach the interview stage.</EmptyState> : (
        <Table caption="Applicants in deliberation">
          <thead><tr><th className={th}>Applicant</th><th className={th}>Departments</th><th className={th}>Stage</th><th className={th}>Scorecards</th><th className={th}>Recommendations</th><th className={th}>Proposals</th></tr></thead>
          <tbody>{data.rows.map((r) => (
            <tr key={r.id}>
              <td className={td}><Link href={`/hub/deliberation/${r.id}`} className="font-semibold">{r.applicant}</Link></td>
              <td className={td}>{r.departments.join(", ")}</td>
              <td className={td}><StageBadge stage={r.stage} decision={r.decision} />{r.released && <span className="ml-2 text-sm text-ink-3">released</span>}</td>
              <td className={td}>{r.expected ? `${r.scorecards} of ${r.expected}` : "—"}{r.expected > 0 && r.scorecards < r.expected && <span className="ml-2"><Badge tone="pollen">waiting</Badge></span>}</td>
              <td className={td}>{r.yes || r.no ? <>{r.yes} yes · {r.no} no{r.yes && r.no ? <span className="ml-2"><Badge tone="pollen">split</Badge></span> : null}</> : "—"}</td>
              <td className={td}>{r.proposals}</td>
            </tr>
          ))}</tbody>
        </Table>
      )}
    </div>
  );
}
