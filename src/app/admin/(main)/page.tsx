import Link from "next/link";
import { AdminCodeFlow, AdminSignInForm } from "./forms";
import { Alert, Badge, EmptyState, Table, td, th } from "@/components/ui";
import { adminEmail, adminSessionHash, hasAdminPassword } from "@/lib/admin/auth";
import { withApplicant } from "@/lib/db/context";
import { formatDate } from "@/lib/format";
import { formatReference } from "@/lib/open-requests/reference";
import { formatSlotShort } from "@/lib/booking/time";
import { OUTCOME_LABEL, type Outcome } from "@/lib/decisions/emails";
import { RollingCount, RowDrops } from "@/components/admin-motion";

const OUTCOME_TONE: Record<Outcome, "leaf" | "pollen" | "neutral"> = { accept: "leaf", waitlist: "pollen", decline: "neutral" };

interface Row {
  id: string; reference: string; first_name: string; last_name: string; email: string; grade: string;
  department: string; available_times: string; handled_at: Date | null; created_at: Date;
}

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const hash = await adminSessionHash();
  if (!hash) {
    const email = adminEmail();
    if (!(await hasAdminPassword())) {
      return (
        <div className="card mx-auto max-w-md rounded-[var(--radius-panel)] px-6 py-8 sm:px-8 sm:py-10">
          <h1 className="text-[1.875rem] leading-tight sm:text-[2.25rem]">Set up the admin password</h1>
          <p className="mt-3 text-ink-2">Choose the one password the team uses to read interview requests here.</p>
          <div className="mt-8">
            {email ? <AdminCodeFlow mode="setup" email={email} /> : <Alert tone="danger">The admin email address isn&apos;t set up on the server yet.</Alert>}
          </div>
        </div>
      );
    }
    return (
      <div className="card mx-auto max-w-md rounded-[var(--radius-panel)] px-6 py-8 sm:px-8 sm:py-10">
        <h1 className="text-[1.875rem] leading-tight sm:text-[2.25rem]">Admin sign-in</h1>
        <p className="mt-3 text-ink-2">Enter the team&apos;s admin password. This browser stays signed in for 30 days.</p>
        <div className="mt-8"><AdminSignInForm /></div>
      </div>
    );
  }

  const all = (await searchParams).show === "all";
  const [rows, times, tz, progress, counts] = await withApplicant(null, async (tx) => {
    const rows = await tx<Row[]>`select * from hub.admin_list_requests(${hash}, ${!all})`;
    const [n] = await tx<{ fresh: number; total: number }[]>`
      select (select count(*)::int from hub.admin_list_requests(${hash}, true)) as fresh,
             (select count(*)::int from hub.admin_list_requests(${hash}, false)) as total`;
    const times = await tx<{ request_id: string; starts_at: Date }[]>`select * from hub.admin_booking_times(${hash})`;
    const [c] = await tx<{ timezone: string }[]>`select timezone from hub.chapters where id = hub.chapter()`;
    const progress = await tx<{ request_id: string; submitted: number; needed: number; outcome: Outcome | null }[]>`select * from hub.admin_request_progress(${hash})`;
    return [rows, new Map(times.map((t) => [t.request_id, t.starts_at])), c!.timezone, new Map(progress.map((p) => [p.request_id, p])), n!] as const;
  });
  return (
    <div>
      <h1 className="text-[1.75rem] leading-tight sm:text-[2rem]">Interview requests</h1>
      <p className="mt-1.5 text-ink-2">Every request is also emailed to the team. Reply to the applicant from Gmail.</p>
      <nav aria-label="Filter" className="mt-5 flex gap-5">
        {/* The counts roll like an odometer from the numbers last seen on this device (admin-motion.tsx). */}
        {all ? <Link href="/admin">New requests · <RollingCount value={counts.fresh} name="new" /></Link> : <span className="font-semibold" aria-current="page">New requests · <RollingCount value={counts.fresh} name="new" /></span>}
        {all ? <span className="font-semibold" aria-current="page">All requests · <RollingCount value={counts.total} name="all" /></span> : <Link href="/admin?show=all">All requests · <RollingCount value={counts.total} name="all" /></Link>}
      </nav>
      <div className="mt-5">
        {rows.length === 0 ? (
          <EmptyState title={all ? "No requests yet." : "No new requests."}>
            {all ? "Requests appear here as soon as someone sends the form." : "Everything has been handled."}
          </EmptyState>
        ) : (
          <Table caption={all ? "All interview requests, newest first" : "New interview requests, newest first"}>
            <thead>
              <tr>
                <th className={th}>Name</th><th className={th}>Reference</th><th className={th}>Department</th>
                <th className={th}>Grade</th><th className={th}>Interview</th><th className={th}>Scores</th><th className={th}>Decision</th><th className={th}>Received</th><th className={th}>Status</th>
              </tr>
            </thead>
            <tbody data-rows="requests">
              {rows.map((r) => (
                <tr key={r.id} data-created={r.created_at.toISOString()}>
                  <td className={td}><Link href={`/admin/requests/${r.id}`} transitionTypes={["nav-forward"]}>{r.first_name} {r.last_name}</Link></td>
                  <td className={`${td} tabular-nums tracking-wide`}>{formatReference(r.reference)}</td>
                  <td className={td}>{r.department}</td>
                  <td className={td}>{r.grade}</td>
                  <td className={td}>{times.has(r.id) ? formatSlotShort(times.get(r.id)!, tz) : "Not booked"}</td>
                  <td className={td}>{progress.get(r.id)?.needed ? `${progress.get(r.id)!.submitted} of ${progress.get(r.id)!.needed}` : "–"}</td>
                  <td className={td}>{progress.get(r.id)?.outcome ? <Badge tone={OUTCOME_TONE[progress.get(r.id)!.outcome!]}>{OUTCOME_LABEL[progress.get(r.id)!.outcome!]}</Badge> : "–"}</td>
                  <td className={td}>{formatDate(r.created_at)}</td>
                  <td className={td}>{r.handled_at ? "Handled" : "New"}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        {/* Requests that arrived since you last looked drop in (admin-motion.tsx). */}
        <RowDrops table="requests" />
      </div>
    </div>
  );
}
