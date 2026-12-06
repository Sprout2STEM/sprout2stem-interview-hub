import { requestNow } from "@/lib/time";
import type { Metadata } from "next";
import { RunJobsButton } from "./run-jobs";
import { Alert, Badge, Bar, PageHeader, Panel } from "@/components/ui";
import { hasRole, requireStaff } from "@/lib/auth/viewer";
import { config } from "@/lib/config";
import { withStaff } from "@/lib/db/context";
import { formatBytes, formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "System and usage" };
export const dynamic = "force-dynamic";

interface Usage {
  database_bytes: number; emails_today: number; emails_month: number; emails_queued: number; emails_manual: number; emails_failed: number;
  video_minutes_month: number; jobs_pending: number; jobs_failed: number; last_backup: string | null; last_restore_drill: string | null; active_sessions: number;
}

const DB_FREE_BYTES = 500 * 1024 * 1024;

export default async function HealthPage() {
  const viewer = await requireStaff({ roles: ["super_admin", "president", "coordinator"] });
  const c = config();
  const d = await withStaff(viewer.userId, async (tx) => {
    const [u] = await tx<{ u: Usage }[]>`select hub.usage_snapshot() as u`;
    const report = hasRole(viewer, "super_admin", "president")
      ? (await tx<{ run_at: Date; findings: { data_class: string; keep_days: number; mode: string; would_delete: number }[] }[]>`
          select run_at, findings from hub.retention_reports where chapter_id = hub.chapter() order by run_at desc limit 1`)[0] : undefined;
    return { u: u!.u, report };
  });
  const u = d.u;
  const meters: [string, number, number, string][] = [
    ["Database storage (Supabase Free allows 500 MB)", u.database_bytes, DB_FREE_BYTES, `${formatBytes(u.database_bytes)} of 500 MB`],
    [`Emails sent today (Hub limit ${c.EMAIL_DAILY_LIMIT})`, u.emails_today, c.EMAIL_DAILY_LIMIT, `${u.emails_today} of ${c.EMAIL_DAILY_LIMIT}`],
    [`Emails sent this month (Hub limit ${c.EMAIL_MONTHLY_LIMIT})`, u.emails_month, c.EMAIL_MONTHLY_LIMIT, `${u.emails_month} of ${c.EMAIL_MONTHLY_LIMIT}`],
  ];
  const backupAge = u.last_backup ? (requestNow() - new Date(u.last_backup).getTime()) / 86_400_000 : null;

  return (
    <div className="space-y-6">
      <PageHeader title="System and usage" description="Free-tier usage the Hub can measure. Limits are set below each provider's free allowance so nothing can become billable." />
      {backupAge === null && <Alert tone="warning" title="No backup recorded yet">Run the encrypted backup (see the operations runbook) and a restore drill before real applicants use the Hub.</Alert>}
      {backupAge !== null && backupAge > 2 && <Alert tone="warning" title="The last backup is more than two days old" />}

      <Panel title="Usage against free limits">
        <ul className="space-y-4">{meters.map(([label, value, max, text]) => {
          const pct = max ? Math.min(100, (value / max) * 100) : 0;
          return (
            <li key={label}>
              <div className="flex flex-wrap justify-between gap-2 text-sm"><span>{label}</span><span className="font-semibold">{text}</span></div>
              <div role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={value} aria-valuetext={text}>
                <Bar percent={pct} tone={pct > 80 ? "danger" : pct > 60 ? "pollen" : "leaf"} />
              </div>
            </li>
          );
        })}</ul>
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Services">
          <dl className="space-y-2.5">
            <div className="flex justify-between gap-3"><dt>Email</dt><dd>{c.EMAIL_PROVIDER === "manual" ? <Badge tone="pollen">Manual outbox</Badge> : <Badge tone="leaf">{c.EMAIL_PROVIDER === "smtp" ? "Organization Gmail" : "Resend"}</Badge>}</dd></div>
            <div className="flex justify-between gap-3"><dt>Video</dt><dd><Badge tone="sky">Google Meet links</Badge></dd></div>
            <div className="flex justify-between gap-3"><dt>Embedded video minutes this month</dt><dd>{u.video_minutes_month} (no embedded provider is connected)</dd></div>
            <div className="flex justify-between gap-3"><dt>Emails waiting / failed</dt><dd>{u.emails_queued + u.emails_manual} / {u.emails_failed}</dd></div>
            <div className="flex justify-between gap-3"><dt>Scheduled jobs pending / failed</dt><dd>{u.jobs_pending} / {u.jobs_failed}</dd></div>
            <div className="flex justify-between gap-3"><dt>Active sessions</dt><dd>{u.active_sessions}</dd></div>
          </dl>
        </Panel>
        <Panel title="Backups">
          <dl className="space-y-2.5">
            <div className="flex justify-between gap-3"><dt>Last encrypted backup</dt><dd>{u.last_backup ? formatDateTime(u.last_backup) : "Never"}</dd></div>
            <div className="flex justify-between gap-3"><dt>Last successful restore drill</dt><dd>{u.last_restore_drill ? formatDateTime(u.last_restore_drill) : "Never"}</dd></div>
          </dl>
          {hasRole(viewer, "super_admin", "president") && <div className="mt-4"><RunJobsButton /></div>}
        </Panel>
      </div>

      {d.report && (
        <Panel title="Retention report (report-only)" description={`Generated ${formatDateTime(d.report.run_at)}. Nothing is deleted automatically until an adult adviser approves the retention policy.`}>
          <ul className="divide-y divide-line">{d.report.findings.map((f) => (
            <li key={f.data_class} className="flex flex-wrap justify-between gap-2 py-2">
              <span>{f.data_class.replaceAll("_", " ")} <span className="text-sm text-ink-3">(keep {f.keep_days} days)</span></span>
              <span>{f.mode === "active" ? `${f.would_delete} left after today's deletion` : `${f.would_delete} would be deleted`} · <Badge tone={f.mode === "active" ? "danger" : "neutral"}>{f.mode === "active" ? "deleting automatically" : "report-only"}</Badge></span>
            </li>
          ))}</ul>
        </Panel>
      )}
    </div>
  );
}
