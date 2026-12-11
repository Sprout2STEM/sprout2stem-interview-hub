import "server-only";
import { config } from "@/lib/config";
import { allChapterIds, authSql, withJobs, type Tx } from "@/lib/db/context";
import { enqueueEmail, processEmailQueue } from "@/lib/email/queue";
import { decisionReady, interviewerAssigned, interviewReminder, scorecardOverdue } from "@/lib/email/templates";
import { formatDateTime } from "@/lib/format";
import { pruneRateLimits } from "@/lib/auth/rate-limit";
import { bookingUrl } from "@/lib/booking/keys";
import { adminRequestUrl, queueEmails, teamAddresses } from "@/lib/booking/notify";
import { formatSlot, zoneName } from "@/lib/booking/time";
import { inviteUrl } from "@/lib/call/keys";
import { bookingReminder, bookingReminderToTeam } from "@/lib/email/templates";

export interface TickReport {
  chapters: number;
  released: number;
  emails: { sent: number; manual: number; deferred: number; failed: number };
  reminders: number;
  retentionReports: number;
}

/** Records a one-time marker; returns true only the first time a key is seen. */
async function once(tx: Tx, key: string, kind: string): Promise<boolean> {
  const rows = await tx`insert into hub.jobs (chapter_id, kind, run_at, status, unique_key, finished_at)
                        values (hub.chapter(), ${kind}, now(), 'done', ${key}, now())
                        on conflict (unique_key) do nothing returning id`;
  return rows.length > 0;
}

/**
 * The scheduled job runner. Safe to run as often as every minute and to run twice at once:
 * every step is idempotent (unique keys, SKIP LOCKED queue claims, idempotent email keys).
 */
interface DueReminder {
  slot_id: string; starts_at: Date; ends_at: Date; first_name: string; last_name: string; email: string;
  call_id: string | null; request_id: string; timezone: string;
}

/** Booked interviews starting within about 90 minutes: one reminder to the applicant and one to the team. */
async function sendBookingReminders(chapterId: string): Promise<void> {
  const due = await withJobs(chapterId, (tx) => tx<DueReminder[]>`select * from hub.due_interview_reminders()`);
  if (due.length === 0) return;
  const team = await teamAddresses();
  for (const d of due) {
    const when = formatSlot(d.starts_at, d.ends_at, d.timezone);
    const zone = zoneName(d.timezone);
    const name = `${d.first_name} ${d.last_name}`;
    await withJobs(chapterId, async (tx) => {
      const key = `booking_reminder:${d.slot_id}:${d.starts_at.getTime()}`;
      await queueEmails(tx, [d.email], "booking.reminder", bookingReminder({
        firstName: d.first_name, when, zone, callUrl: d.call_id ? inviteUrl(d.call_id) : bookingUrl(d.request_id),
      }), key);
      await queueEmails(tx, team, "booking.reminder_team", bookingReminderToTeam({ name, when, zone, adminUrl: adminRequestUrl(d.request_id) }), `${key}:team`);
      await tx`select hub.mark_reminded(${d.slot_id})`;
    });
  }
}

export async function runTick(): Promise<TickReport> {
  const base = config().APP_BASE_URL;
  const report: TickReport = { chapters: 0, released: 0, emails: { sent: 0, manual: 0, deferred: 0, failed: 0 }, reminders: 0, retentionReports: 0 };

  for (const chapterId of await allChapterIds()) {
    report.chapters++;
    await withJobs(chapterId, async (tx) => {
      const [r] = await tx<{ n: number }[]>`select hub.release_due_batches() as n`;
      report.released += r?.n ?? 0;
      const tz = (await tx<{ timezone: string }[]>`select timezone from hub.chapters where id = hub.chapter()`)[0]?.timezone;

      // Decision emails for released decisions (one per decision version).
      const released = await tx<{ id: string; user_id: string; email: string; name: string }[]>`
        select d.id, a.applicant_user_id as user_id, p.contact_email as email, coalesce(p.preferred_name, p.first_name) as name
        from hub.decisions d join hub.applications a on a.id = d.application_id
        join hub.applicant_profiles p on p.user_id = a.applicant_user_id
        where d.released_at is not null and d.released_at > now() - interval '7 days'`;
      for (const d of released) {
        await enqueueEmail(tx, { to: d.email, userId: d.user_id, template: "decision.released", rendered: decisionReady(d.name, `${base}/portal/decision`), priority: 2, key: `decision-released:${d.id}` });
      }

      // Applicant reminders 24 hours and 1 hour before.
      const upcoming = await tx<{ id: string; starts_at: Date; user_id: string; email: string; name: string; hours: number }[]>`
        select i.id, i.starts_at, a.applicant_user_id as user_id, p.contact_email as email, coalesce(p.preferred_name, p.first_name) as name,
               extract(epoch from (i.starts_at - now())) / 3600 as hours
        from hub.interviews i join hub.applications a on a.id = i.application_id
        join hub.applicant_profiles p on p.user_id = a.applicant_user_id
        where i.status = 'scheduled' and i.starts_at > now() and i.starts_at < now() + interval '24 hours'`;
      for (const i of upcoming) {
        const kind = i.hours <= 1.2 ? "1h" : "24h";
        await enqueueEmail(tx, {
          to: i.email, userId: i.user_id, template: `interview.reminder.${kind}`,
          rendered: interviewReminder(i.name, formatDateTime(i.starts_at, tz), `${base}/portal/interview`, kind === "1h" ? "in about an hour" : "tomorrow"),
          priority: 1, key: `reminder-${kind}:${i.id}`,
        });
        report.reminders++;
      }

      // New assignments → email the interviewer once.
      const assigned = await tx<{ id: string; interview_id: string; starts_at: Date; email: string; name: string }[]>`
        select ia.id, ia.interview_id, i.starts_at, sm.email, sm.display_name as name
        from hub.interview_assignments ia join hub.interviews i on i.id = ia.interview_id
        join hub.staff_members sm on sm.id = ia.staff_member_id
        where i.status = 'scheduled' and ia.created_at > now() - interval '3 days'`;
      for (const a of assigned) {
        await enqueueEmail(tx, {
          to: a.email, userId: null, template: "interview.assigned",
          rendered: interviewerAssigned(a.name.split(" ")[0] ?? a.name, formatDateTime(a.starts_at, tz), `${base}/hub/interviews/${a.interview_id}`),
          priority: 3, key: `assigned:${a.id}`,
        });
      }

      // Overdue scorecards: reminders at 12 and 24 hours, department-lead escalation at 48 hours.
      const overdue = await tx<{ interview_id: string; staff_id: string; email: string; name: string; hours: number }[]>`
        select i.id as interview_id, sm.id as staff_id, sm.email, sm.display_name as name,
               extract(epoch from (now() - i.ends_at)) / 3600 as hours
        from hub.interviews i join hub.interview_assignments ia on ia.interview_id = i.id
        join hub.staff_members sm on sm.id = ia.staff_member_id
        where i.status in ('completed', 'in_progress') and i.ends_at < now() - interval '12 hours'
          and i.ends_at > now() - interval '14 days'
          and not exists (select 1 from hub.scorecards s where s.interview_id = i.id and s.staff_member_id = ia.staff_member_id and s.status = 'submitted')`;
      for (const o of overdue) {
        const mark = o.hours >= 48 ? 48 : o.hours >= 24 ? 24 : 12;
        await enqueueEmail(tx, {
          to: o.email, userId: null, template: "scorecard.overdue",
          rendered: scorecardOverdue(o.name.split(" ")[0] ?? o.name, `${base}/hub/interviews/${o.interview_id}`, mark),
          priority: 3, key: `overdue-${mark}:${o.interview_id}:${o.staff_id}`,
        });
        if (mark === 48 && (await once(tx, `escalate:${o.interview_id}:${o.staff_id}`, "escalation"))) {
          await tx`select hub.notify_role('department_lead', 'scorecard.escalation', 'A scorecard is 48 hours overdue',
                                          ${`${o.name} has not submitted a scorecard.`}, ${`/hub/interviews/${o.interview_id}`})`;
        }
      }

      // Daily retention: delete what active rules cover (none until the adult adviser's approval is
      // recorded and a Super Admin turns a rule on), then report what each rule would delete.
      const today = new Date().toISOString().slice(0, 10);
      if (await once(tx, `retention:${today}`, "retention_report")) {
        await tx`select hub.enforce_retention()`;
        await tx`select hub.retention_report()`;
        report.retentionReports++;
      }
    });

    await sendBookingReminders(chapterId);

    const e = await processEmailQueue(chapterId);
    report.emails.sent += e.sent;
    report.emails.manual += e.manual;
    report.emails.deferred += e.deferred;
    report.emails.failed += e.failed;
  }

  await pruneRateLimits();
  // Interview call setup messages are kept a day at most.
  const [firstChapter] = await allChapterIds();
  if (firstChapter) await withJobs(firstChapter, (tx) => tx`select hub.prune_call_signals()`);
  await authSql()`delete from hub_auth.email_codes where created_at < now() - interval '1 day'`;
  await authSql()`delete from hub_auth.sessions where (expires_at < now() - interval '7 days') or (revoked_at < now() - interval '7 days')`;
  return report;
}
