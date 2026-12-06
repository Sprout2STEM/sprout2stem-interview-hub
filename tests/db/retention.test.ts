// Retention enforcement: off until the adult adviser's approval is recorded, then only for the rules a
// Super Admin turned on, only for data older than the rule allows, and only from the job runner.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, as, closeAll, errorOf } from "../helpers/db";
import { buildScenario, type Scenario } from "../helpers/fixtures";

let s: Scenario;
let draftApp: string;
const staffCtx = (userId: string) => ({ userId, chapterId: s.chapterA, actorKind: "staff" as const });
const jobsCtx = () => ({ userId: null, chapterId: s.chapterA, actorKind: "system" as const });

beforeAll(async () => {
  s = await buildScenario();
  const sql = admin();
  await sql`insert into hub.retention_policies (chapter_id, data_class, description, keep_days) values
    (${s.chapterA}, 'unsubmitted_drafts', 'Drafts', 30), (${s.chapterA}, 'operational_logs', 'Logs', 90),
    (${s.chapterA}, 'declined_evaluations', 'Declined', 183), (${s.chapterA}, 'audit_log', 'Audit', 730)`;
  // An old draft application, an old and a new log entry, and an old audit entry (timestamps set
  // directly, skipping the touch triggers, as only a test would).
  const [{ id: user }] = await sql<[{ id: string }]>`insert into hub_auth.users (email) values (${`draft.${s.suffix}@example.test`}) returning id`;
  await sql`insert into hub.applicant_profiles (user_id, first_name, last_name, age_group, contact_email, privacy_notice_version, privacy_accepted_at)
            values (${user}, 'Drew', 'Draft', '18_plus', ${`draft.${s.suffix}@example.test`}, 'test-v1', now())`;
  await sql.begin(async (tx) => {
    await tx`set local session_replication_role = replica`;
    const [{ id }] = await tx<[{ id: string }]>`
      insert into hub.applications (chapter_id, cycle_id, applicant_user_id, form_version_id, status, stage, updated_at)
      values (${s.chapterA}, ${s.cycleA}, ${user}, ${s.formA}, 'draft', 'new', now() - interval '400 days') returning id`;
    draftApp = id;
    await tx`insert into hub.device_checks (chapter_id, user_id, camera_ok, mic_ok, speaker_ok, network_ok, created_at) values
      (${s.chapterA}, ${user}, true, true, true, true, now() - interval '100 days'), (${s.chapterA}, ${user}, true, true, true, true, now())`;
    await tx`insert into hub.audit_events (chapter_id, actor_kind, action, created_at) values (${s.chapterA}, 'system', 'test.old_entry', now() - interval '800 days')`;
  });
});
afterAll(async () => closeAll());

const count = async (q: Promise<{ n: number }[]>) => (await q)[0]!.n;

describe("retention enforcement", () => {
  it("can't be turned on before the adviser's approval is recorded, even by a Super Admin", async () => {
    const err = await errorOf(as("hub_staff_rt", staffCtx(s.users.superAdmin), (tx) =>
      tx`update hub.retention_policies set mode = 'active', adviser_review_ref = 'Adviser review 2027-01' where chapter_id = ${s.chapterA} and data_class = 'unsubmitted_drafts'`));
    expect(err).toMatch(/adviser's approval before turning on automatic deletion/);
  });

  it("deletes nothing while no approval is recorded, even if a rule were active", async () => {
    await admin().begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`update hub.retention_policies set mode = 'active', adviser_review_ref = 'forced for test' where chapter_id = ${s.chapterA} and data_class = 'unsubmitted_drafts'`;
    });
    const out = await as("hub_jobs_rt", jobsCtx(), (tx) => tx<{ r: unknown[] }[]>`select hub.enforce_retention() as r`);
    expect(out[0]!.r).toEqual([]);
    expect(await count(admin()<{ n: number }[]>`select count(*)::int as n from hub.applications where id = ${draftApp}`)).toBe(1);
    await admin()`update hub.retention_policies set mode = 'report_only', adviser_review_ref = null where chapter_id = ${s.chapterA}`;
  });

  it("lets only a Super Admin turn a rule on once the approval is recorded, and records who did it", async () => {
    await admin()`insert into hub.platform_settings (chapter_id, key, value) values (${s.chapterA}, 'adviser_launch_approval', ${admin().json({ approved: true, reference: "test", adviser: "Test Adviser" })})
                  on conflict (chapter_id, key) do update set value = excluded.value`;
    for (const who of [s.users.president, s.users.coordinator]) {
      const rows = await as("hub_staff_rt", staffCtx(who), (tx) =>
        tx`update hub.retention_policies set mode = 'active', adviser_review_ref = 'Adviser review 2027-01' where chapter_id = ${s.chapterA} and data_class = 'unsubmitted_drafts' returning id`).catch(() => []);
      expect(rows).toHaveLength(0);
    }
    await as("hub_staff_rt", staffCtx(s.users.superAdmin), (tx) =>
      tx`update hub.retention_policies set mode = 'active', adviser_review_ref = 'Adviser review 2027-01' where chapter_id = ${s.chapterA} and data_class in ('unsubmitted_drafts', 'operational_logs', 'audit_log')`);
    const [p] = await admin()<{ activated_by: string | null }[]>`select activated_by from hub.retention_policies where chapter_id = ${s.chapterA} and data_class = 'unsubmitted_drafts'`;
    expect(p!.activated_by).toBe(s.users.superAdmin);
  });

  it("runs only from the job runner", async () => {
    const err = await errorOf(as("hub_staff_rt", staffCtx(s.users.superAdmin), (tx) => tx`select hub.enforce_retention()`));
    expect(err).toMatch(/permission denied|only from the job runner/);
  });

  it("deletes only data covered by active rules and older than they allow, and logs the run", async () => {
    const enforce = async () => Object.fromEntries((await as("hub_jobs_rt", jobsCtx(), (tx) =>
      tx<{ r: { data_class: string; deleted: number }[] }[]>`select hub.enforce_retention() as r`))[0]!.r.map((x) => [x.data_class, x.deleted]));
    const appsBefore = await count(admin()<{ n: number }[]>`select count(*)::int as n from hub.applications where chapter_id = ${s.chapterA}`);

    // The cycle is still accepting applications, so even a long-untouched draft is kept; old logs go.
    let byClass = await enforce();
    expect(byClass).toMatchObject({ unsubmitted_drafts: 0, operational_logs: 1, audit_log: 1 });
    expect(byClass.declined_evaluations).toBeUndefined(); // still report-only
    expect(await count(admin()<{ n: number }[]>`select count(*)::int as n from hub.applications where id = ${draftApp}`)).toBe(1);

    // 40 days after the deadline (the rule says 30), the unsubmitted draft is deleted.
    await admin().begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`update hub.cycles set closes_at = now() - interval '40 days' where id = ${s.cycleA}`;
    });
    byClass = await enforce();
    expect(byClass).toMatchObject({ unsubmitted_drafts: 1 });

    expect(await count(admin()<{ n: number }[]>`select count(*)::int as n from hub.applications where id = ${draftApp}`)).toBe(0);
    expect(await count(admin()<{ n: number }[]>`select count(*)::int as n from hub.applications where chapter_id = ${s.chapterA}`)).toBe(appsBefore - 1);
    expect(await count(admin()<{ n: number }[]>`select count(*)::int as n from hub.device_checks where chapter_id = ${s.chapterA}`)).toBe(1); // the recent one stays
    expect(await count(admin()<{ n: number }[]>`select count(*)::int as n from hub.audit_events where chapter_id = ${s.chapterA} and action = 'test.old_entry'`)).toBe(0);
    expect(await count(admin()<{ n: number }[]>`select count(*)::int as n from hub.audit_events where chapter_id = ${s.chapterA} and action = 'retention.enforced'`)).toBe(2);
  });
});
