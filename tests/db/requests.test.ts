// Interview requests and team notification addresses, enforced by the database for every role.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, as, closeAll, errorOf } from "../helpers/db";
import { buildScenario, type Scenario } from "../helpers/fixtures";

let s: Scenario;
let alex: { user: string; app: string };
let drew: { user: string; app: string };
const staffCtx = (userId: string) => ({ userId, chapterId: s.chapterA, actorKind: "staff" as const });
const applicantCtx = (userId: string) => ({ userId, chapterId: s.chapterA, actorKind: "applicant" as const });

async function applicant(name: string, status: "submitted" | "draft") {
  const sql = admin();
  const [{ id: user }] = await sql<[{ id: string }]>`insert into hub_auth.users (email) values (${`${name.toLowerCase()}.${s.suffix}@example.test`}) returning id`;
  await sql`insert into hub.applicant_profiles (user_id, first_name, last_name, age_group, contact_email, privacy_notice_version, privacy_accepted_at)
            values (${user}, ${name}, 'Testperson', '18_plus', ${`${name.toLowerCase()}.${s.suffix}@example.test`}, 'test-v1', now())`;
  const [{ id: app }] = await sql<[{ id: string }]>`
    insert into hub.applications (chapter_id, cycle_id, applicant_user_id, form_version_id, status, stage, submitted_at)
    values (${s.chapterA}, ${s.cycleA}, ${user}, ${s.formA}, ${status}, 'new', ${status === "submitted" ? new Date() : null}) returning id`;
  await sql`insert into hub.application_choices (chapter_id, application_id, track_id, rank) values (${s.chapterA}, ${app}, ${s.tracks.tutoring}, 1)`;
  return { user, app };
}

beforeAll(async () => {
  s = await buildScenario();
  alex = await applicant("Alex", "submitted");
  drew = await applicant("Drew", "draft");
});
afterAll(async () => closeAll());

const request = (who: string, app: string, pref = "Weekday evenings") =>
  as("hub_applicant_rt", applicantCtx(who), (tx) => tx<{ id: string }[]>`select hub.request_interview(${app}, ${pref}, 'online', '') as id`);

describe("interview requests", () => {
  it("can be made only by the applicant, and only after submitting", async () => {
    expect(await errorOf(request(drew.user, alex.app))).toMatch(/not_found/);
    expect(await errorOf(request(drew.user, drew.app))).toMatch(/submit your application first/);
    expect(await errorOf(request(alex.user, alex.app, "x"))).toMatch(/tell us which days/);
    const id = (await request(alex.user, alex.app))[0]!.id;
    expect(id).toBeTruthy();
    // A second request updates the same one while it's pending.
    const again = (await request(alex.user, alex.app, "Saturday mornings"))[0]!.id;
    expect(again).toBe(id);
  });

  it("is visible to its applicant and the team, never to other applicants, and can't be written directly", async () => {
    const own = await as("hub_applicant_rt", applicantCtx(alex.user), (tx) => tx`select preferred_times from hub.interview_requests`);
    expect(own.map((r) => r.preferred_times)).toEqual(["Saturday mornings"]);
    const other = await as("hub_applicant_rt", applicantCtx(drew.user), (tx) => tx`select 1 from hub.interview_requests`);
    expect(other).toHaveLength(0);
    const team = await as("hub_staff_rt", staffCtx(s.users.coordinator), (tx) => tx`select 1 from hub.interview_requests where application_id = ${alex.app}`);
    expect(team).toHaveLength(1);
    expect(await errorOf(as("hub_staff_rt", staffCtx(s.users.president), (tx) =>
      tx`insert into hub.interview_requests (chapter_id, application_id, preferred_times, format) values (${s.chapterA}, ${drew.app}, 'any', 'online')`))).toMatch(/permission denied/);
    expect(await errorOf(as("hub_applicant_rt", applicantCtx(alex.user), (tx) =>
      tx`update hub.interview_requests set status = 'approved'`))).toMatch(/permission denied/);
  });

  it("can be answered only by the team's leads, once, and approving invites the applicant", async () => {
    const id = (await admin()<{ id: string }[]>`select id from hub.interview_requests where application_id = ${alex.app}`)[0]!.id;
    expect(await errorOf(as("hub_staff_rt", staffCtx(s.users.interviewer3), (tx) => tx`select hub.decide_interview_request(${id}, true, '')`))).toMatch(/not_found|not_authorized/);
    expect(await errorOf(as("hub_applicant_rt", applicantCtx(alex.user), (tx) => tx`select hub.decide_interview_request(${id}, true, '')`))).toMatch(/permission denied/);

    await as("hub_staff_rt", staffCtx(s.users.coordinator), (tx) => tx`select hub.decide_interview_request(${id}, true, 'See you soon')`);
    const [app] = await admin()<{ stage: string }[]>`select stage from hub.applications where id = ${alex.app}`;
    expect(app!.stage).toBe("interview");
    const notes = await admin()`select 1 from hub.notifications where user_id = ${alex.user} and kind = 'interview.invited'`;
    expect(notes.length).toBeGreaterThan(0);
    expect(await errorOf(as("hub_staff_rt", staffCtx(s.users.president), (tx) => tx`select hub.decide_interview_request(${id}, false, '')`))).toMatch(/already been answered/);
    expect(await errorOf(request(alex.user, alex.app))).toMatch(/already been answered/);
  });
});

describe("team notification addresses", () => {
  it("can be set only by the President or a Super Admin, with valid addresses", async () => {
    expect(await errorOf(as("hub_staff_rt", staffCtx(s.users.coordinator), (tx) => tx`select hub.set_notification_emails(${["team@example.org"]})`))).toMatch(/not_authorized/);
    expect(await errorOf(as("hub_staff_rt", staffCtx(s.users.president), (tx) => tx`select hub.set_notification_emails(${["not-an-email"]})`))).toMatch(/not a valid email/);
    await as("hub_staff_rt", staffCtx(s.users.president), (tx) => tx`select hub.set_notification_emails(${["Team@Example.org", "lead@example.org"]})`);
    const [row] = await as("hub_jobs_rt", { userId: null, chapterId: s.chapterA, actorKind: "system" }, (tx) =>
      tx<{ value: string[] }[]>`select value from hub.platform_settings where chapter_id = ${s.chapterA} and key = 'notification_emails'`);
    expect(row!.value.sort()).toEqual(["lead@example.org", "team@example.org"]);
    const applicantView = await as("hub_applicant_rt", applicantCtx(alex.user), (tx) => tx`select 1 from hub.platform_settings where key = 'notification_emails'`);
    expect(applicantView).toHaveLength(0);
  });
});
