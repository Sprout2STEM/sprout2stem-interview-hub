import { requestNow } from "@/lib/time";
import type { Metadata } from "next";
import { executeDeletionAction, logDeletionRequestAction } from "../actions";
import { ActionForm } from "@/components/action-form";
import { Badge, EmptyState, Field, Input, LinkButton, PageHeader, Panel } from "@/components/ui";
import { hasRole, requireStaff } from "@/lib/auth/viewer";
import { withStaff } from "@/lib/db/context";
import { formatDate, formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Data requests" };
export const dynamic = "force-dynamic";

export default async function DeletionsPage() {
  const viewer = await requireStaff({ roles: ["super_admin", "president", "coordinator"] });
  const rows = await withStaff(viewer.userId, (tx) =>
    tx<{ id: string; status: string; requested_via: string; requester_note: string | null; due_at: Date; created_at: Date; completed_at: Date | null; outcome_note: string | null; name: string | null }[]>`
      select r.id, r.status, r.requested_via, r.requester_note, r.due_at, r.created_at, r.completed_at, r.outcome_note,
             (select p.first_name || ' ' || p.last_name from hub.applicant_profiles p where p.user_id = r.subject_user_id) as name
      from hub.deletion_requests r where r.chapter_id = hub.chapter() order by (r.status = 'received') desc, r.due_at`);
  const canExecute = hasRole(viewer, "super_admin", "president");
  return (
    <div className="space-y-6">
      <PageHeader title="Data requests" description="Deletion requests must be completed within 30 days. Completing one deletes the applicant's data, pseudonymizes the activity log and records a tombstone so a restored backup is re-scrubbed." />
      {canExecute && (
        <Panel title="Restore tombstones" description="One-way hashes of deleted applicants (no personal data). Keep the latest list with your backups so a restore re-deletes everyone, including people deleted after the backup was made.">
          <LinkButton href="/hub/organization/deletions/tombstones" variant="secondary" prefetch={false}>Download tombstone list</LinkButton>
        </Panel>
      )}
      {rows.length === 0 ? <EmptyState title="No requests" /> : (
        <div className="space-y-3">{rows.map((r) => {
          const overdue = r.status === "received" && new Date(r.due_at).getTime() < requestNow();
          return (
            <Panel key={r.id} title={r.name ?? "Deleted applicant"} description={`Received ${formatDateTime(r.created_at)} · ${r.requested_via === "applicant" ? "from the applicant" : "logged by staff"}`}
              actions={r.status === "received" ? <Badge tone={overdue ? "danger" : "pollen"}>{overdue ? "Overdue" : `Due ${formatDate(r.due_at)}`}</Badge> : <Badge tone="leaf">Completed</Badge>}>
              {r.requester_note && <p className="mb-3 text-ink-2">“{r.requester_note}”</p>}
              {r.status === "completed" && <p className="text-sm text-ink-3">Completed {formatDateTime(r.completed_at)}. {r.outcome_note}</p>}
              {r.status === "received" && canExecute && (
                <ActionForm action={executeDeletionAction} submitLabel="Delete this applicant's data" variant="danger" hidden={{ id: r.id }}>
                  <Field label='Type "delete" to confirm' htmlFor={`c-${r.id}`} hint="This can't be undone. Afterwards, download the tombstone list and keep it with the backups.">
                    <Input id={`c-${r.id}`} name="confirm" autoComplete="off" className="max-w-48" />
                  </Field>
                </ActionForm>
              )}
              {r.status === "received" && !canExecute && <p className="text-sm text-ink-3">The President or Super Admin completes deletions.</p>}
            </Panel>
          );
        })}</div>
      )}
      <Panel title="Log a request received another way" description="For example, an email from an applicant or their parent or guardian. Confirm their identity first.">
        <ActionForm action={logDeletionRequestAction} submitLabel="Log request" variant="secondary">
          <Field label="Applicant's email" htmlFor="d-email"><Input id="d-email" name="email" type="email" /></Field>
          <Field label="Note" htmlFor="d-note" optional><Input id="d-note" name="note" placeholder="How the request arrived and how identity was confirmed" /></Field>
        </ActionForm>
      </Panel>
    </div>
  );
}
