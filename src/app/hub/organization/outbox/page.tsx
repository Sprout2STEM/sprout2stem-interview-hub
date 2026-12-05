import type { Metadata } from "next";
import { markEmailAction } from "../actions";
import { ActionForm } from "@/components/action-form";
import { Alert, Badge, EmptyState, PageHeader, Panel } from "@/components/ui";
import { requireStaff } from "@/lib/auth/viewer";
import { config } from "@/lib/config";
import { withStaff } from "@/lib/db/context";
import { formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Email outbox" };
export const dynamic = "force-dynamic";

export default async function OutboxPage() {
  const viewer = await requireStaff({ roles: ["super_admin", "president", "coordinator"] });
  const rows = await withStaff(viewer.userId, (tx) =>
    tx<{ id: string; to_email: string; template: string; subject: string; body_text: string; status: string; priority: number; created_at: Date; sent_at: Date | null; last_error: string | null }[]>`
      select id, to_email, template, subject, body_text, status, priority, created_at, sent_at, last_error from hub.outbound_emails
      where chapter_id = hub.chapter() order by (status in ('manual', 'failed')) desc, created_at desc limit 100`);
  const waiting = rows.filter((r) => r.status === "manual" || r.status === "failed");
  const manualMode = config().EMAIL_PROVIDER === "manual";

  return (
    <div className="space-y-6">
      <PageHeader title="Email outbox" description="Every message the Hub sends or queues. Sign-in codes are never stored here." />
      {manualMode && <Alert tone="info" title="Manual email mode">No email provider is connected, so messages wait here. Send each one from the recruitment email account, then mark it as sent. Sign-in codes can&apos;t be sent this way — production needs an email provider for sign-in.</Alert>}
      {waiting.length > 0 && (
        <section aria-labelledby="waiting" className="space-y-3">
          <h2 id="waiting" className="text-lg">Waiting to be sent by hand ({waiting.length})</h2>
          {waiting.map((e) => (
            <Panel key={e.id} title={e.subject} description={`To ${e.to_email} · queued ${formatDateTime(e.created_at)}`}
              actions={<Badge tone={e.status === "failed" ? "danger" : "pollen"}>{e.status === "failed" ? "Failed" : "Send by hand"}</Badge>}>
              {e.last_error && <p className="mb-2 text-sm text-danger">{e.last_error}</p>}
              <pre className="whitespace-pre-wrap rounded-[var(--radius-control)] bg-sunken p-3 font-sans text-[0.95rem] text-ink-2">{e.body_text}</pre>
              <div className="mt-3 flex flex-wrap gap-2">
                <ActionForm action={markEmailAction} submitLabel="Mark as sent" variant="secondary" className="contents" hidden={{ id: e.id, status: "manually_sent" }} />
                <ActionForm action={markEmailAction} submitLabel="Cancel" variant="quiet" className="contents" hidden={{ id: e.id, status: "cancelled" }} />
              </div>
            </Panel>
          ))}
        </section>
      )}
      <section aria-labelledby="all">
        <h2 id="all" className="mb-3 text-lg">Recent messages</h2>
        {rows.length === 0 ? <EmptyState title="No emails yet" /> : (
          <ul className="divide-y divide-line rounded-[var(--radius-panel)] border border-line bg-surface">
            {rows.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                <span className="min-w-0"><span className="font-semibold">{e.subject}</span><span className="block text-sm text-ink-3">{e.to_email} · {e.template} · {formatDateTime(e.created_at)}</span></span>
                <Badge tone={e.status === "sent" || e.status === "manually_sent" ? "leaf" : e.status === "failed" ? "danger" : "neutral"}>{e.status.replace("_", " ")}</Badge>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
