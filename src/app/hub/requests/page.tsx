import type { Metadata } from "next";
import Link from "next/link";
import { decideRequestAction } from "./actions";
import { ActionForm } from "@/components/action-form";
import { Alert, Badge, EmptyState, Field, PageHeader, Panel, Textarea } from "@/components/ui";
import { requireStaff } from "@/lib/auth/viewer";
import { withStaff } from "@/lib/db/context";
import { formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Interview requests" };
export const dynamic = "force-dynamic";

const FORMAT_LABEL: Record<string, string> = { online: "Online", in_person: "In person", either: "Either" };

interface Row {
  id: string; application_id: string; status: string; preferred_times: string; format: string; notes: string | null;
  decision_note: string | null; created_at: Date; decided_at: Date | null; name: string; email: string; age_group: string; departments: string[];
}

export default async function RequestsPage({ searchParams }: { searchParams: Promise<{ done?: string }> }) {
  const { done } = await searchParams;
  const viewer = await requireStaff({ roles: ["president", "coordinator", "department_lead"] });
  const rows = await withStaff(viewer.userId, (tx) => tx<Row[]>`
    select r.id, r.application_id, r.status, r.preferred_times, r.format, r.notes, r.decision_note, r.created_at, r.decided_at,
           coalesce(p.preferred_name, p.first_name) || ' ' || p.last_name as name, p.contact_email as email, p.age_group,
           coalesce((select array_agg(d.name order by c.rank nulls last, d.name) from hub.application_choices c
                     join hub.tracks t on t.id = c.track_id join hub.departments d on d.id = t.department_id
                     where c.application_id = r.application_id), '{}') as departments
    from hub.interview_requests r join hub.applications a on a.id = r.application_id
    join hub.applicant_profiles p on p.user_id = a.applicant_user_id
    where r.chapter_id = hub.chapter()
    order by (r.status = 'pending') desc, r.created_at desc
    limit 200`);
  const pending = rows.filter((r) => r.status === "pending");
  const answered = rows.filter((r) => r.status !== "pending");

  return (
    <div className="space-y-6">
      <PageHeader title="Interview requests" description="Applicants request an interview after submitting. Approving invites them to choose a time from Scheduling; both choices email the applicant." />
      {done === "approved" && <Alert tone="success">Approved. The applicant was emailed to choose an interview time.</Alert>}
      {done === "declined" && <Alert tone="success">Declined. The applicant was emailed.</Alert>}
      {pending.length === 0 ? <EmptyState title="No requests waiting">New requests also arrive by email at the team&apos;s notification addresses.</EmptyState> : (
        <div className="space-y-4">{pending.map((r) => <RequestCard key={r.id} r={r} />)}</div>
      )}
      {answered.length > 0 && (
        <Panel title="Answered">
          <ul className="divide-y divide-line">{answered.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span><Link href={`/hub/applicants/${r.application_id}`} className="font-semibold">{r.name}</Link> <span className="text-sm text-ink-3">{r.departments.join(", ")}</span></span>
              <span className="text-sm">
                <Badge tone={r.status === "approved" ? "leaf" : "neutral"}>{r.status}</Badge> {formatDateTime(r.decided_at)}
              </span>
            </li>
          ))}</ul>
        </Panel>
      )}
    </div>
  );
}

function RequestCard({ r }: { r: Row }) {
  return (
    <Panel title={r.name} description={`Requested ${formatDateTime(r.created_at)} · ${r.email} · ${r.age_group === "13_17" ? "13 to 17" : "18 or older"}`}
      actions={<Link href={`/hub/applicants/${r.application_id}`} className="font-semibold">View application</Link>}>
      <dl className="grid gap-3 sm:grid-cols-[12rem_1fr]">
        <dt className="text-ink-3">Departments</dt><dd>{r.departments.length ? r.departments.join(", ") : "—"}</dd>
        <dt className="text-ink-3">Available</dt><dd className="whitespace-pre-wrap">{r.preferred_times}</dd>
        <dt className="text-ink-3">Format</dt><dd>{FORMAT_LABEL[r.format] ?? r.format}</dd>
        {r.notes && <><dt className="text-ink-3">Anything else</dt><dd className="whitespace-pre-wrap">{r.notes}</dd></>}
      </dl>
      <div className="mt-5 grid gap-4 md:grid-cols-2">
        <ActionForm action={decideRequestAction} submitLabel="Approve and invite to choose a time" hidden={{ id: r.id, decision: "approve" }}>
          <p className="text-sm text-ink-3">Make sure Scheduling has open interview times for their department first.</p>
        </ActionForm>
        <ActionForm action={decideRequestAction} submitLabel="Decline" variant="secondary" hidden={{ id: r.id, decision: "decline" }}>
          <Field label="Note to the applicant" htmlFor={`note-${r.id}`} optional>
            <Textarea id={`note-${r.id}`} name="note" maxLength={1000} className="min-h-16" />
          </Field>
        </ActionForm>
      </div>
    </Panel>
  );
}
