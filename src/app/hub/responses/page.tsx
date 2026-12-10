import type { Metadata } from "next";
import Link from "next/link";
import { ApplicationAnswers } from "@/components/application-answers";
import { Badge, EmptyState, KeyValue, PageHeader, Select, buttonClass, cx } from "@/components/ui";
import { applicantId, INTERVIEW_STATUS_TONE, interviewStatus } from "@/lib/applicant-id";
import { requireStaff } from "@/lib/auth/viewer";
import { withStaff } from "@/lib/db/context";
import { formatDate, formatDateTime } from "@/lib/format";
import { applicationAnswers } from "@/lib/staff/applicants";

export const metadata: Metadata = { title: "Application responses" };
export const dynamic = "force-dynamic";

interface Row {
  id: string; applicant_number: string | null; submitted_at: Date | null; updated_at: Date; status: string;
  name: string; grade_level: string | null; contact_email: string; age_group: string; rank: number | null; choices: number;
  interview_status: string | null; interview_at: Date | null; decision: string | null;
}

/** Every application, by department: one tab per department, each response opening to the full answers. */
export default async function ResponsesPage({ searchParams }: { searchParams: Promise<{ department?: string; cycle?: string; show?: string }> }) {
  const viewer = await requireStaff({ roles: ["president", "coordinator", "department_lead"] });
  const sp = await searchParams;
  const drafts = sp.show === "drafts";
  const data = await withStaff(viewer.userId, async (tx) => {
    const cycles = await tx<{ id: string; name: string }[]>`
      select id, name from hub.cycles where chapter_id = hub.chapter() order by (status = 'open') desc, created_at desc`;
    const cycleId = cycles.find((c) => c.id === sp.cycle)?.id ?? cycles[0]?.id;
    if (!cycleId) return null;
    // Counts go through row-level security too, so department leads see their own departments' numbers.
    const departments = await tx<{ id: string; name: string; n: number }[]>`
      select d.id, d.name,
        (select count(distinct a.id)::int from hub.applications a join hub.application_choices c on c.application_id = a.id
         join hub.tracks t2 on t2.id = c.track_id
         where t2.department_id = d.id and a.cycle_id = ${cycleId} and a.status = ${drafts ? "draft" : "submitted"}) as n
      from hub.tracks t join hub.departments d on d.id = t.department_id
      where t.cycle_id = ${cycleId} and (t.status = 'active' or exists (select 1 from hub.application_choices c where c.track_id = t.id))
      order by d.name`;
    const current = departments.find((d) => d.id === sp.department) ?? departments.find((d) => d.n > 0) ?? departments[0];
    if (!current) return { cycles, cycleId, departments, current: null, rows: [] as Row[], answers: [] };
    const rows = await tx<Row[]>`
      select a.id, a.applicant_number::text, a.submitted_at, a.updated_at, a.status,
             coalesce(p.preferred_name, p.first_name) || ' ' || p.last_name as name, p.grade_level, p.contact_email, p.age_group,
             c.rank, (select count(*)::int from hub.application_choices c2 where c2.application_id = a.id) as choices,
             (select i.status from hub.interviews i where i.application_id = a.id and i.status <> 'cancelled' order by i.starts_at desc limit 1) as interview_status,
             (select i.starts_at from hub.interviews i where i.application_id = a.id and i.status <> 'cancelled' order by i.starts_at desc limit 1) as interview_at,
             (select dc.outcome from hub.decisions dc where dc.application_id = a.id) as decision
      from hub.applications a
      join hub.applicant_profiles p on p.user_id = a.applicant_user_id
      join hub.application_choices c on c.application_id = a.id
      join hub.tracks t on t.id = c.track_id
      where t.department_id = ${current.id} and a.cycle_id = ${cycleId} and a.status = ${drafts ? "draft" : "submitted"}
      order by a.submitted_at desc nulls last, a.updated_at desc`;
    const answers = await applicationAnswers(tx, rows.map((r) => r.id), current.id);
    if (rows.length) await tx`select hub.audit('responses.viewed', 'department', ${current.id}, ${tx.json({ applications: rows.length })})`;
    return { cycles, cycleId, departments, current, rows, answers };
  });

  if (!data) return <div><PageHeader title="Application responses" /><EmptyState title="No recruitment rounds yet" /></div>;
  const { cycles, cycleId, departments, current, rows, answers } = data;
  const link = (q: Record<string, string | undefined>) => {
    const p = new URLSearchParams(Object.entries({ cycle: sp.cycle, department: current?.id, show: sp.show, ...q }).filter(([, v]) => v) as [string, string][]);
    return `/hub/responses?${p.toString()}`;
  };

  return (
    <div>
      <PageHeader title="Application responses"
        description="Every application by department. Open one to read the full answers." />

      <div className="mb-5 flex flex-wrap items-end gap-3">
        {cycles.length > 1 && (
          <form className="flex items-end gap-2">
            <label className="sr-only" htmlFor="cycle">Round</label>
            <Select id="cycle" name="cycle" defaultValue={cycleId}>
              {cycles.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
            <button className={buttonClass("secondary")}>Show</button>
          </form>
        )}
        <div className="flex gap-2" role="group" aria-label="Which applications">
          <Link href={link({ show: undefined })} aria-current={!drafts ? "page" : undefined}
            className={cx("rounded-full border px-3 py-1.5 text-sm font-semibold no-underline", !drafts ? "border-leaf bg-leaf-tint text-leaf-dark" : "border-line text-ink-2")}>Submitted</Link>
          <Link href={link({ show: "drafts" })} aria-current={drafts ? "page" : undefined}
            className={cx("rounded-full border px-3 py-1.5 text-sm font-semibold no-underline", drafts ? "border-leaf bg-leaf-tint text-leaf-dark" : "border-line text-ink-2")}>Still writing</Link>
        </div>
      </div>

      <nav aria-label="Departments" className="mb-6 flex flex-wrap gap-2 border-b border-line pb-3">
        {departments.map((d) => (
          <Link key={d.id} href={link({ department: d.id })} aria-current={d.id === current?.id ? "page" : undefined}
            className={cx("rounded-[var(--radius-control)] px-3 py-2 font-semibold no-underline",
              d.id === current?.id ? "bg-leaf text-white" : "bg-surface text-ink-2 hover:bg-sunken")}>
            {d.name} <span className={cx("ml-1 text-sm", d.id === current?.id ? "text-white/90" : "text-ink-3")}>{d.n}</span>
          </Link>
        ))}
      </nav>

      {!current || rows.length === 0 ? (
        <EmptyState title={drafts ? "No applications in progress for this department" : "No submitted applications for this department yet"}>
          {drafts ? "Applications show here while applicants are still writing them." : "They appear here as soon as an applicant submits."}
        </EmptyState>
      ) : (
        <ul className="space-y-3">
          {rows.map((r) => {
            const status = interviewStatus(r.interview_status, r.decision);
            return (
              <li key={r.id}>
                <details className="group rounded-[var(--radius-panel)] border border-line bg-surface">
                  <summary className="flex cursor-pointer flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3.5">
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold">{r.name}</span>
                      <span className="block text-sm text-ink-3">
                        {applicantId(r.applicant_number)}{r.grade_level ? ` · ${r.grade_level}` : ""} · {r.submitted_at ? `Submitted ${formatDate(r.submitted_at)}` : `Last saved ${formatDate(r.updated_at)}`}
                        {r.choices > 1 && r.rank ? ` · Choice ${r.rank} of ${r.choices}` : ""}
                      </span>
                    </span>
                    {r.age_group === "13_17" && <Badge tone="sky">Under 18</Badge>}
                    <Badge tone={INTERVIEW_STATUS_TONE[status]}>{status}</Badge>
                    <span className="text-sm font-semibold text-leaf-dark group-open:hidden">Read answers</span>
                    <span className="hidden text-sm font-semibold text-leaf-dark group-open:inline">Hide answers</span>
                  </summary>
                  <div className="space-y-5 border-t border-line px-4 py-4">
                    <KeyValue items={[
                      ["Applicant ID", applicantId(r.applicant_number)],
                      ["Email", r.contact_email],
                      ["Grade", r.grade_level || "—"],
                      ["Interview", r.interview_at ? `${formatDateTime(r.interview_at)} (${status})` : status],
                    ]} />
                    <ApplicationAnswers answers={answers.filter((a) => a.application_id === r.id)} />
                    <p><Link href={`/hub/applicants/${r.id}`} className="font-semibold">Open the applicant&apos;s page</Link> to review, move them along, or start an interview.</p>
                  </div>
                </details>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
