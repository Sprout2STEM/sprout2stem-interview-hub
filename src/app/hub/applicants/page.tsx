import type { Metadata } from "next";
import Link from "next/link";
import { Badge, EmptyState, Input, LinkButton, PageHeader, Select, Table, buttonClass, td, th } from "@/components/ui";
import { hasRole, requireStaff } from "@/lib/auth/viewer";
import { withStaff } from "@/lib/db/context";
import { formatDate, formatDateTime } from "@/lib/format";
import { StageBadge } from "@/components/stage-badge";
import { listApplicants, STAGE_LABEL, STAGES } from "@/lib/staff/applicants";
import { applicantId, INTERVIEW_STATUS_TONE, interviewStatus } from "@/lib/applicant-id";

export const metadata: Metadata = { title: "Applicants" };
export const dynamic = "force-dynamic";

export default async function ApplicantsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const viewer = await requireStaff({ roles: ["president", "coordinator", "department_lead"] });
  const sp = await searchParams;
  const { rows, departments, cycles } = await withStaff(viewer.userId, async (tx) => {
    const cycles = await tx<{ id: string; name: string }[]>`select id, name from hub.cycles where chapter_id = hub.chapter() order by created_at desc`;
    const cycleId = sp.cycle ?? cycles[0]?.id;
    return {
      cycles,
      departments: await tx<{ id: string; name: string }[]>`select id, name from hub.departments where chapter_id = hub.chapter() and active order by name`,
      rows: await listApplicants(tx, { cycleId, q: sp.q, department: sp.department, stage: sp.stage, status: sp.status ?? "submitted" }),
    };
  });
  const exportParams = new URLSearchParams(Object.entries(sp).filter(([, v]) => v) as [string, string][]).toString();

  return (
    <div>
      <PageHeader
        title="Applicants"
        description={hasRole(viewer, "department_lead") && !hasRole(viewer, "president", "coordinator") ? "Applicants who chose your department." : undefined}
        actions={hasRole(viewer, "president", "coordinator", "department_lead") && <LinkButton href={`/hub/applicants/export?${exportParams}`} variant="secondary" prefetch={false}>Export CSV</LinkButton>}
      />
      <form className="mb-5 grid gap-3 rounded-[var(--radius-panel)] border border-line bg-surface p-4 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_1fr_1fr_auto]" role="search">
        <label className="sr-only" htmlFor="q">Search</label>
        <Input id="q" name="q" placeholder="Search by name, email or Applicant ID" defaultValue={sp.q} />
        <label className="sr-only" htmlFor="cycle">Cycle</label>
        <Select id="cycle" name="cycle" defaultValue={sp.cycle}>
          {cycles.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Select>
        <label className="sr-only" htmlFor="department">Department</label>
        <Select id="department" name="department" defaultValue={sp.department ?? ""}>
          <option value="">All departments</option>
          {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </Select>
        <label className="sr-only" htmlFor="stage">Stage</label>
        <Select id="stage" name="stage" defaultValue={sp.stage ?? ""}>
          <option value="">All stages</option>
          {STAGES.map((s) => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}
        </Select>
        <label className="sr-only" htmlFor="status">Status</label>
        <Select id="status" name="status" defaultValue={sp.status ?? "submitted"}>
          <option value="submitted">Submitted</option>
          <option value="draft">Drafts</option>
          <option value="withdrawn">Withdrawn</option>
        </Select>
        <button className={buttonClass("secondary")}>Filter</button>
      </form>

      {rows.length === 0 ? (
        <EmptyState title="No applicants match these filters">Try another stage or department, or clear the search.</EmptyState>
      ) : (
        <Table caption="Applicants">
          <thead>
            <tr>
              <th className={th}>Applicant</th>
              <th className={th}>Grade</th>
              <th className={th}>Departments</th>
              <th className={th}>Stage</th>
              <th className={th}>Interview status</th>
              <th className={th}>Interview</th>
              <th className={th}>Scorecards</th>
              <th className={th}>Submitted</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="hover:bg-sunken/50">
                <td className={td}>
                  <Link href={`/hub/applicants/${r.id}`} className="font-semibold">
                    {r.preferred_name || r.first_name} {r.last_name}
                  </Link>
                  {r.age_group === "13_17" && <span className="ml-2 align-middle"><Badge tone="sky">Under 18</Badge></span>}
                  <span className="block text-sm text-ink-3">{applicantId(r.applicant_number)} · {r.contact_email}</span>
                </td>
                <td className={td}>{r.grade_level || <span className="text-ink-3">—</span>}</td>
                <td className={td}>{r.departments.map((d, i) => <span key={d} className="block">{i === 0 && r.departments.length > 1 ? `1. ${d}` : r.departments.length > 1 ? `${i + 1}. ${d}` : d}</span>)}</td>
                <td className={td}><StageBadge stage={r.stage} decision={r.decision} /></td>
                <td className={td}>{(() => { const s = interviewStatus(r.interview_status, r.decision); return <Badge tone={INTERVIEW_STATUS_TONE[s]}>{s}</Badge>; })()}</td>
                <td className={td}>{r.interview_at ? <>{formatDateTime(r.interview_at)}<span className="block text-sm text-ink-3">{r.interview_status}</span></> : <span className="text-ink-3">—</span>}</td>
                <td className={td}>{r.scorecards_submitted}</td>
                <td className={td}>{formatDate(r.submitted_at)}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      <p className="mt-3 text-sm text-ink-3">{rows.length} {rows.length === 1 ? "applicant" : "applicants"}</p>
    </div>
  );
}
