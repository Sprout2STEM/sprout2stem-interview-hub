import Link from "next/link";
import { AdminCodeFlow, AdminSignInForm } from "./forms";
import { Alert, EmptyState, Table, td, th } from "@/components/ui";
import { adminEmail, adminSessionHash, hasAdminPassword } from "@/lib/admin/auth";
import { withApplicant } from "@/lib/db/context";
import { formatDate } from "@/lib/format";
import { formatReference } from "@/lib/open-requests/reference";
import { formatSlotDay, formatSlotTime } from "@/lib/booking/time";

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
        <div className="glass rise mx-auto max-w-md rounded-[var(--radius-panel)] px-6 py-8 sm:px-8 sm:py-10">
          <h1 className="display-title text-[2.2rem] leading-[1.1] sm:text-[2.6rem]">Set up the admin password</h1>
          <p className="mt-3 text-ink-2">Choose the one password the team uses to read interview requests here.</p>
          <div className="mt-8">
            {email ? <AdminCodeFlow mode="setup" email={email} /> : <Alert tone="danger">The admin email address isn&apos;t set up on the server yet.</Alert>}
          </div>
        </div>
      );
    }
    return (
      <div className="glass rise mx-auto max-w-md rounded-[var(--radius-panel)] px-6 py-8 sm:px-8 sm:py-10">
        <h1 className="display-title text-[2.2rem] leading-[1.1] sm:text-[2.6rem]">Admin sign-in</h1>
        <p className="mt-3 text-ink-2">Enter the team&apos;s admin password. This browser stays signed in for 30 days.</p>
        <div className="mt-8"><AdminSignInForm /></div>
      </div>
    );
  }

  const all = (await searchParams).show === "all";
  const [rows, times, tz] = await withApplicant(null, async (tx) => {
    const rows = await tx<Row[]>`select * from hub.admin_list_requests(${hash}, ${!all})`;
    const times = await tx<{ request_id: string; starts_at: Date }[]>`select * from hub.admin_booking_times(${hash})`;
    const [c] = await tx<{ timezone: string }[]>`select timezone from hub.chapters where id = hub.chapter()`;
    return [rows, new Map(times.map((t) => [t.request_id, t.starts_at])), c!.timezone] as const;
  });
  return (
    <div>
      <h1 className="display-title text-[2rem] leading-[1.1] sm:text-[2.5rem]">Interview requests</h1>
      <p className="mt-1.5 text-ink-2">Every request is also emailed to the team. Reply to the applicant from Gmail.</p>
      <nav aria-label="Filter" className="mt-5 flex gap-5">
        {all ? <Link href="/admin">New requests</Link> : <span className="font-semibold" aria-current="page">New requests</span>}
        {all ? <span className="font-semibold" aria-current="page">All requests</span> : <Link href="/admin?show=all">All requests</Link>}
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
                <th className={th}>Grade</th><th className={th}>Interview</th><th className={th}>Received</th><th className={th}>Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className={td}><Link href={`/admin/requests/${r.id}`}>{r.first_name} {r.last_name}</Link></td>
                  <td className={`${td} font-mono`}>{formatReference(r.reference)}</td>
                  <td className={td}>{r.department}</td>
                  <td className={td}>{r.grade}</td>
                  <td className={td}>{times.has(r.id) ? `${formatSlotDay(times.get(r.id)!, tz).replace(/, d{4}$/, "")}, ${formatSlotTime(times.get(r.id)!, tz)}` : "Not booked"}</td>
                  <td className={td}>{formatDate(r.created_at)}</td>
                  <td className={td}>{r.handled_at ? "Handled" : "New"}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </div>
    </div>
  );
}
