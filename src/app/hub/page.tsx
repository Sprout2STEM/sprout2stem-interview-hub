import { requestNow } from "@/lib/time";
import type { Metadata } from "next";
import Link from "next/link";
import { Alert, Badge, PageHeader, Panel } from "@/components/ui";
import { hasRole, requireStaff } from "@/lib/auth/viewer";
import { withStaff } from "@/lib/db/context";
import { formatDateTime } from "@/lib/format";
import { myInterviews } from "@/lib/staff/interviews";
import { STAGE_LABEL, type Stage } from "@/lib/staff/applicants";

export const metadata: Metadata = { title: "Home" };
export const dynamic = "force-dynamic";

export default async function HubHome({ searchParams }: { searchParams: Promise<{ denied?: string }> }) {
  const viewer = await requireStaff();
  const sp = await searchParams;
  const leader = hasRole(viewer, "president", "coordinator", "department_lead");
  const data = await withStaff(viewer.userId, async (tx) => {
    const mine = await myInterviews(tx);
    const stages = leader ? await tx<{ stage: Stage; n: number }[]>`
      select a.stage, count(*)::int as n from hub.applications a
      where a.chapter_id = hub.chapter() and a.status = 'submitted' group by a.stage` : [];
    const drafts = leader ? (await tx<{ n: number }[]>`select count(*)::int as n from hub.applications where chapter_id = hub.chapter() and status = 'draft'`)[0]?.n ?? 0 : 0;
    const notifications = await tx<{ id: string; title: string; body: string; link: string | null; created_at: Date; read_at: Date | null }[]>`
      select id, title, body, link, created_at, read_at from hub.notifications where user_id = ${viewer.userId} order by created_at desc limit 8`;
    const deletionsDue = hasRole(viewer, "super_admin", "president", "coordinator")
      ? (await tx<{ n: number }[]>`select count(*)::int as n from hub.deletion_requests where chapter_id = hub.chapter() and status = 'received'`)[0]?.n ?? 0 : 0;
    const manualEmails = hasRole(viewer, "super_admin", "president", "coordinator")
      ? (await tx<{ n: number }[]>`select count(*)::int as n from hub.outbound_emails where chapter_id = hub.chapter() and status in ('manual', 'failed')`)[0]?.n ?? 0 : 0;
    const requests = leader ? (await tx<{ n: number }[]>`select count(*)::int as n from hub.interview_requests where chapter_id = hub.chapter() and status = 'pending'`)[0]?.n ?? 0 : 0;
    return { mine, stages, drafts, notifications, deletionsDue, manualEmails, requests };
  });
  const now = requestNow();
  const today = data.mine.filter((i) => i.ends_at.getTime() > now && i.starts_at.getTime() < now + 36 * 3_600_000 && i.status !== "completed");
  const toScore = data.mine.filter((i) => i.ends_at.getTime() < now && i.my_scorecard !== "submitted" && i.status !== "no_show");

  return (
    <div className="space-y-6">
      <PageHeader title={`Hello, ${viewer.staff.displayName.split(" ")[0]}`} description="Here's what needs your attention." />
      {sp.denied && <Alert tone="warning">Your role doesn&apos;t include that page.</Alert>}
      {data.requests > 0 && <Alert tone="info" title={`${data.requests} interview ${data.requests === 1 ? "request is" : "requests are"} waiting`}><Link href="/hub/requests">Review interview requests</Link></Alert>}
      {data.deletionsDue > 0 && <Alert tone="warning" title={`${data.deletionsDue} data deletion ${data.deletionsDue === 1 ? "request is" : "requests are"} waiting`}><Link href="/hub/organization/deletions">Review requests</Link> — they must be completed within 30 days.</Alert>}
      {data.manualEmails > 0 && <Alert tone="info" title={`${data.manualEmails} ${data.manualEmails === 1 ? "email needs" : "emails need"} to be sent by hand`}><Link href="/hub/organization/outbox">Open the email outbox</Link></Alert>}

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Your next interviews">
          {today.length === 0 ? <p className="text-ink-3">Nothing in the next 36 hours.</p> : (
            <ul className="divide-y divide-line">
              {today.map((i) => (
                <li key={i.id} className="py-2.5">
                  <Link href={`/hub/interviews/${i.id}`} className="font-semibold">{i.applicant}</Link>
                  <p className="text-sm text-ink-3">{formatDateTime(i.starts_at)} · {i.mode === "online" ? "Online" : "In person"} · {i.department}</p>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="Scorecards to submit">
          {toScore.length === 0 ? <p className="text-ink-3">You&apos;re all caught up.</p> : (
            <ul className="divide-y divide-line">
              {toScore.map((i) => (
                <li key={i.id} className="flex items-center justify-between gap-2 py-2.5">
                  <Link href={`/hub/interviews/${i.id}`} className="font-semibold">{i.applicant}</Link>
                  <Badge tone={now - i.ends_at.getTime() > 24 * 3_600_000 ? "danger" : "pollen"}>{now - i.ends_at.getTime() > 24 * 3_600_000 ? "Overdue" : "Due within 24 h"}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        {leader && (
          <Panel title="Recruitment pipeline" actions={<Link href="/hub/applicants" className="text-sm font-semibold">All applicants</Link>}>
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {(["new", "screening", "interview", "deliberation", "decided", "screened_out"] as Stage[]).map((s) => (
                <div key={s} className="rounded-[var(--radius-control)] bg-sunken px-3 py-2">
                  <dt className="text-sm text-ink-3">{STAGE_LABEL[s]}</dt>
                  <dd className="text-2xl font-bold">{data.stages.find((x) => x.stage === s)?.n ?? 0}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-3 text-sm text-ink-3">{data.drafts} applications in progress (not yet submitted).</p>
          </Panel>
        )}
        <Panel title="Notifications">
          {data.notifications.length === 0 ? <p className="text-ink-3">No notifications yet.</p> : (
            <ul className="space-y-2.5">
              {data.notifications.map((n) => (
                <li key={n.id}>
                  <p className={n.read_at ? "" : "font-semibold"}>{n.link ? <Link href={n.link}>{n.title}</Link> : n.title}</p>
                  {n.body && <p className="text-sm text-ink-2">{n.body}</p>}
                  <p className="text-sm text-ink-3">{formatDateTime(n.created_at)}</p>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}
