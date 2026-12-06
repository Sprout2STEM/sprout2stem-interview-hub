import { requestNow } from "@/lib/time";
import type { Metadata } from "next";
import Link from "next/link";
import { Badge, EmptyState, PageHeader, Table, td, th } from "@/components/ui";
import { requireStaff } from "@/lib/auth/viewer";
import { withStaff } from "@/lib/db/context";
import { formatDateTime } from "@/lib/format";
import { myInterviews, type MyInterview } from "@/lib/staff/interviews";

export const metadata: Metadata = { title: "My interviews" };
export const dynamic = "force-dynamic";

export default async function MyInterviewsPage() {
  const viewer = await requireStaff();
  const rows = await withStaff(viewer.userId, (tx) => myInterviews(tx));
  const now = requestNow();
  const upcoming = rows.filter((r) => r.ends_at.getTime() >= now && ["scheduled", "in_progress"].includes(r.status));
  const past = rows.filter((r) => !upcoming.includes(r)).reverse();
  const overdue = past.filter((r) => r.my_scorecard !== "submitted" && r.status !== "no_show");

  return (
    <div className="space-y-8">
      <PageHeader title="My interviews" description="Interviews you're assigned to. Scorecards are due within 24 hours." />
      {overdue.length > 0 && (
        <section aria-labelledby="overdue">
          <h2 id="overdue" className="mb-3 text-lg">Scorecards to finish</h2>
          <InterviewTable rows={overdue} />
        </section>
      )}
      <section aria-labelledby="upcoming">
        <h2 id="upcoming" className="mb-3 text-lg">Upcoming</h2>
        {upcoming.length === 0 ? <EmptyState title="No upcoming interviews">Add your availability on the Scheduling page so applicants can book with you.</EmptyState> : <InterviewTable rows={upcoming} />}
      </section>
      {past.length > 0 && (
        <section aria-labelledby="past">
          <h2 id="past" className="mb-3 text-lg">Past</h2>
          <InterviewTable rows={past} />
        </section>
      )}
    </div>
  );
}

function InterviewTable({ rows }: { rows: MyInterview[] }) {
  return (
    <Table caption="Interviews">
      <thead><tr><th className={th}>When</th><th className={th}>Applicant</th><th className={th}>Department</th><th className={th}>Format</th><th className={th}>Your scorecard</th></tr></thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id}>
            <td className={td}><Link href={`/hub/interviews/${r.id}`} className="font-semibold">{formatDateTime(r.starts_at)}</Link></td>
            <td className={td}>{r.applicant}{r.role === "lead" && <>{" "}<span className="ml-1 text-sm text-ink-3">(you lead)</span></>}</td>
            <td className={td}>{r.department}</td>
            <td className={td}>{r.mode === "online" ? "Online" : `In person${r.location ? ` · ${r.location}` : ""}`}</td>
            <td className={td}>{r.my_scorecard === "submitted" ? <Badge tone="leaf">Submitted</Badge> : r.my_scorecard === "draft" ? <Badge tone="pollen">Draft</Badge> : <Badge>Not started</Badge>}</td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}
