import type { Metadata } from "next";
import { approveNoticeAction, recordAdviserApprovalAction, setDataModeAction, setNotificationEmailsAction, setRetentionModeAction } from "../actions";
import { ActionForm } from "@/components/action-form";
import { Alert, Badge, Checkbox, Field, Input, PageHeader, Panel, Select } from "@/components/ui";
import { hasRole, requireStaff } from "@/lib/auth/viewer";
import { withStaff } from "@/lib/db/context";

export const metadata: Metadata = { title: "Privacy and launch" };
export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const viewer = await requireStaff({ roles: ["super_admin", "president"] });
  const d = await withStaff(viewer.userId, async (tx) => ({
    settings: await tx<{ key: string; value: unknown }[]>`select key, value from hub.platform_settings where chapter_id = hub.chapter()`,
    notices: await tx<{ version: string; audience: string; title: string; status: string; approved_ref: string | null }[]>`
      select version, audience, title, status, approved_ref from hub.privacy_notices where chapter_id = hub.chapter() order by created_at desc, audience`,
    policies: await tx<{ data_class: string; description: string; keep_days: number; mode: string }[]>`
      select data_class, description, keep_days, mode from hub.retention_policies where chapter_id = hub.chapter() order by data_class`,
  }));
  const mode = (d.settings.find((s) => s.key === "data_mode")?.value as string | undefined) ?? "synthetic";
  const notificationValue = d.settings.find((s) => s.key === "notification_emails")?.value;
  const notificationEmails = Array.isArray(notificationValue) ? (notificationValue as string[]) : [];
  const approval = d.settings.find((s) => s.key === "adviser_launch_approval")?.value as { approved?: boolean; reference?: string; adviser?: string; recorded_at?: string } | undefined;

  return (
    <div className="max-w-4xl space-y-6">
      <PageHeader title="Privacy and launch" description="Real applicants must not use the Hub until a trusted adult adviser has reviewed the privacy notices, guardian process, data handling and retention." />

      <Panel title="Launch status">
        <div className="space-y-3">
          <p>Data mode: {mode === "real" ? <Badge tone="leaf">Real data</Badge> : <Badge tone="pollen">Synthetic (demonstration)</Badge>}</p>
          <p>Adult adviser approval: {approval?.approved ? <><Badge tone="leaf">Recorded</Badge> <span className="text-ink-2">{approval.adviser} — {approval.reference}</span></> : <Badge tone="danger">Not recorded</Badge>}</p>
          <Alert tone="info">This page records approvals; it doesn&apos;t replace them. Guardian acknowledgment is not verification of legal guardianship, and nothing in the Hub is legal advice.</Alert>
        </div>
      </Panel>

      {!approval?.approved && (
        <Panel title="Record the adult adviser's approval" description="Do this only after the adviser has reviewed each item below.">
          <ul className="mb-4 list-disc space-y-1 pl-5 text-ink-2">
            <li>The three privacy notices (applicant, ages 13–17, parents and guardians)</li>
            <li>The guardian acknowledgment process and its limitations</li>
            <li>Who can see what (roles), data handling, and the provisional retention periods</li>
            <li>The two-interviewer rule, conflict-of-interest process and interviewer conduct agreement</li>
            <li>Backups, deletion requests and the incident contacts in the operations runbook</li>
          </ul>
          <ActionForm action={recordAdviserApprovalAction} submitLabel="Record approval">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Adviser's name" htmlFor="adviser"><Input id="adviser" name="adviser" /></Field>
              <Field label="Where the approval is recorded" htmlFor="reference"><Input id="reference" name="reference" placeholder="Signed review, 12 Jan 2027, kept by the President" /></Field>
            </div>
            <Checkbox name="confirm" label="The adviser reviewed every item listed above." />
          </ActionForm>
        </Panel>
      )}

      <Panel title="Notifications" description="When an applicant requests an interview, the request is emailed to these addresses (and always appears under Interview requests).">
        <ActionForm action={setNotificationEmailsAction} submitLabel="Save addresses">
          <Field label="Email addresses" htmlFor="emails" hint="Up to 5, separated by commas.">
            <Input id="emails" name="emails" defaultValue={notificationEmails.join(", ")} />
          </Field>
        </ActionForm>
      </Panel>

      <Panel title="Privacy notices">
        <ul className="divide-y divide-line">{d.notices.map((n) => (
          <li key={n.audience + n.version} className="space-y-2 py-3">
            <p className="flex flex-wrap items-center gap-2 font-semibold">{n.title} <Badge tone={n.status === "approved" ? "leaf" : "pollen"}>{n.status}</Badge><span className="text-sm font-normal text-ink-3">version {n.version}</span></p>
            {n.status === "approved" ? <p className="text-sm text-ink-3">{n.approved_ref}</p> : (
              <ActionForm action={approveNoticeAction} submitLabel="Mark as adviser-approved" variant="secondary" className="flex flex-wrap items-end gap-2" hidden={{ version: n.version, audience: n.audience }}>
                <Field label="Review reference" htmlFor={`ref-${n.audience}`}><Input id={`ref-${n.audience}`} name="reference" className="min-w-64" /></Field>
              </ActionForm>
            )}
          </li>
        ))}</ul>
        <p className="mt-3 text-sm text-ink-3">To change a notice&apos;s wording, add a new version in the database (see the operations runbook); approved versions are kept for the record.</p>
      </Panel>

      <Panel title="Retention" description="Each rule starts report-only: the Hub lists what it would delete and deletes nothing. A Super Admin can turn on automatic deletion for a rule only after the adult adviser's approval is recorded; active rules run once a day and every run is logged.">
        <ul className="divide-y divide-line">{d.policies.map((p) => (
          <li key={p.data_class} className="space-y-2 py-3">
            <p className="flex flex-wrap justify-between gap-2">
              <span>{p.description}</span>
              <span className="text-ink-2">Keep {p.keep_days} days · {p.mode === "active" ? <Badge tone="danger">Deleting automatically</Badge> : <Badge>Report-only</Badge>}</span>
            </p>
            {hasRole(viewer, "super_admin") && approval?.approved && (p.mode === "active" ? (
              <ActionForm action={setRetentionModeAction} submitLabel="Switch back to report-only" variant="secondary" hidden={{ data_class: p.data_class, mode: "report_only" }} />
            ) : (
              <ActionForm action={setRetentionModeAction} submitLabel="Turn on automatic deletion" variant="danger" className="flex flex-wrap items-end gap-2" hidden={{ data_class: p.data_class, mode: "active" }}>
                <Field label="Adviser approval reference" htmlFor={`ret-${p.data_class}`}><Input id={`ret-${p.data_class}`} name="reference" className="min-w-64" /></Field>
              </ActionForm>
            ))}
          </li>
        ))}</ul>
        {!approval?.approved && <p className="mt-3 text-sm text-ink-3">Automatic deletion can&apos;t be turned on until the adviser&apos;s approval is recorded. Until then, use deletion requests for individual applicants.</p>}
      </Panel>

      {hasRole(viewer, "super_admin") && (
        <Panel title="Data mode" description="Switching to real data needs the adviser's approval and all three notices approved.">
          <ActionForm action={setDataModeAction} submitLabel="Change data mode" variant="danger">
            <Field label="Mode" htmlFor="mode"><Select id="mode" name="mode" defaultValue={mode}><option value="synthetic">Synthetic (demonstration)</option><option value="real">Real data</option></Select></Field>
          </ActionForm>
        </Panel>
      )}
    </div>
  );
}
