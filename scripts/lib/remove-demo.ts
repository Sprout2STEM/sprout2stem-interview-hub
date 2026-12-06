import type postgres from "postgres";
import { isReservedAddress } from "../../src/lib/email/provider";

export interface RemovalReport {
  applied: boolean;
  people: number;
  staff: number;
  applicants: number;
  applications: number;
  interviews: number;
  scorecards: number;
  notifications: number;
  emails: number;
  cyclesReset: string[];
  kept: number;
}

class DryRun extends Error {}

/**
 * Removes the invented demonstration people (every account on a domain reserved for testing, such as
 * @demo.sprout2stem.test) and everything they created: applications, answers, guardian and
 * accommodation details, interviews, scorecards, decisions, requests, availability, sign-in records.
 * Keeps the organization, departments, interview materials, privacy notices, retention rules, real
 * accounts and the activity log (references to removed people are blanked, like a deletion request).
 * The demo round becomes an unapproved draft, so the team edits its dates before opening it.
 *
 * Refuses to run once the Hub is in real-data mode, and refuses if a real address owns an application.
 * Without `apply`, everything runs inside a transaction that is rolled back (a dry run).
 */
export async function removeDemoData(
  sql: postgres.Sql,
  opts: { apply: boolean; supportContact?: string },
): Promise<RemovalReport> {
  const report: RemovalReport = {
    applied: opts.apply, people: 0, staff: 0, applicants: 0, applications: 0, interviews: 0,
    scorecards: 0, notifications: 0, emails: 0, cyclesReset: [], kept: 0,
  };
  try {
    await sql.begin(async (tx) => {
      const real = await tx<{ slug: string }[]>`
        select c.slug from hub.chapters c join hub.platform_settings s on s.chapter_id = c.id
        where s.key = 'data_mode' and s.value #>> '{}' = 'real'`;
      if (real.length) throw new Error(`Refusing: ${real.map((r) => r.slug).join(", ")} is in real-data mode.`);

      const users = await tx<{ id: string; email: string }[]>`select id, email from hub_auth.users`;
      const demo = users.filter((u) => isReservedAddress(u.email)).map((u) => u.id);
      report.people = demo.length;
      report.kept = users.length - demo.length;

      const realApps = await tx<{ n: number }[]>`
        select count(*)::int as n from hub.applications a join hub_auth.users u on u.id = a.applicant_user_id
        where not (u.id = any(${demo}::uuid[]))`;
      if ((realApps[0]?.n ?? 0) > 0) {
        throw new Error(`Refusing: ${realApps[0]!.n} application(s) belong to real addresses. Remove them through a deletion request instead.`);
      }

      const [c] = await tx<{ staff: number; applicants: number; applications: number; interviews: number; scorecards: number }[]>`
        select (select count(*) from hub.staff_members where user_id = any(${demo}::uuid[]))::int as staff,
               (select count(*) from hub.applicant_profiles where user_id = any(${demo}::uuid[]))::int as applicants,
               (select count(*) from hub.applications where applicant_user_id = any(${demo}::uuid[]))::int as applications,
               (select count(*) from hub.interviews i join hub.applications a on a.id = i.application_id
                 where a.applicant_user_id = any(${demo}::uuid[]))::int as interviews,
               (select count(*) from hub.scorecards s join hub.interviews i on i.id = s.interview_id
                 join hub.applications a on a.id = i.application_id where a.applicant_user_id = any(${demo}::uuid[]))::int as scorecards`;
      Object.assign(report, c);

      // The activity log is kept; references to the removed people are blanked (as a deletion does).
      await tx`set local role hub_definer`;
      await tx`update hub.audit_events
                 set actor_user_id = case when actor_user_id = any(${demo}::uuid[]) then null else actor_user_id end,
                     target_id = case when target_id = any(${demo}::text[]) then 'redacted:demo' else target_id end,
                     metadata = metadata - 'email' - 'name'
               where actor_user_id = any(${demo}::uuid[]) or target_id = any(${demo}::text[])`;
      await tx`reset role`;

      // Applications cascade to answers, choices, requests, interviews, scorecards, notes and decisions.
      await tx`delete from hub.applications where applicant_user_id = any(${demo}::uuid[])`;
      // Messages and email history from the demonstration (sign-in code records are kept for the budget).
      report.notifications = (await tx`delete from hub.notifications returning id`).length;
      report.emails = (await tx`delete from hub.outbound_emails where template <> 'auth.code' or to_user_id = any(${demo}::uuid[]) returning id`).length;
      await tx`delete from hub.outbound_emails where template = 'auth.code' and to_user_id is null
                 and split_part(to_email, '@', 2) ~* '(\\.(test|example|invalid|localhost)$|(^|\\.)example\\.(com|net|org)$)'`;
      // The demo schedule: open slots and invented rooms no longer used by any interview.
      await tx`delete from hub.interview_slots s where not exists (select 1 from hub.interviews i where i.slot_id = s.id)`;
      await tx`delete from hub.locations l where not exists (select 1 from hub.interview_slots s where s.location_id = l.id)
                 and not exists (select 1 from hub.interviews i where i.location_id = l.id)`;
      // People: staff rows (roles, availability), then the accounts (sessions, authenticators, profiles,
      // guardian and accommodation details, consent records).
      await tx`delete from hub.staff_members where user_id = any(${demo}::uuid[])`;
      await tx`update hub.deletion_requests set subject_user_id = null where subject_user_id = any(${demo}::uuid[])`;
      await tx`delete from hub_auth.users where id = any(${demo}::uuid[])`;
      await tx`delete from hub_auth.email_codes where split_part(email, '@', 2) ~* '(\\.(test|example|invalid|localhost)$|(^|\\.)example\\.(com|net|org)$)'`;
      await tx`delete from hub_auth.login_challenges where split_part(email, '@', 2) ~* '(\\.(test|example|invalid|localhost)$|(^|\\.)example\\.(com|net|org)$)'`;
      await tx`delete from hub_auth.rate_limits`;

      // The demo round becomes an unapproved draft for the team to edit before opening it.
      const cycles = await tx<{ name: string }[]>`
        update hub.cycles set name = trim(replace(name, '(demo)', '')), slug = regexp_replace(slug, '-demo$', ''),
                              status = 'draft', approved_at = null, approved_by = null
        where name like '%(demo)%' or slug like '%-demo' returning name`;
      report.cyclesReset = cycles.map((r) => r.name);

      if (opts.supportContact) {
        await tx`update hub.platform_settings set value = ${tx.json(opts.supportContact)}, updated_at = now()
                 where key = 'support_contact'`;
      }
      for (const { id } of await tx<{ id: string }[]>`select id from hub.chapters`) {
        await tx`insert into hub.audit_events (chapter_id, actor_kind, action, metadata)
                 values (${id}, 'system', 'demo.data_removed', ${tx.json({ people: report.people, applications: report.applications, interviews: report.interviews })})`;
      }
      if (!opts.apply) throw new DryRun();
    });
  } catch (err) {
    if (!(err instanceof DryRun)) throw err;
  }
  return report;
}
