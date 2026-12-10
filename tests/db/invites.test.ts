// Application access codes: only the President or coordinator create them; a code opens one
// department's application for one person; it can expire, be revoked, and stops once submitted.
// While codes are required, nobody can start an application without one.
import { createHash, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, as, closeAll, errorOf } from "../helpers/db";
import { buildScenario, type Scenario } from "../helpers/fixtures";

let s: Scenario;
let invitee: string;
let other: string;
const hash = (code: string) => createHash("sha256").update(`invite:${code}`).digest("hex");
const CODE = "K7QF-2MXP-9DTR";
const staff = (userId: string) => ({ userId, chapterId: s.chapterA, actorKind: "staff" as const });
const applicant = (userId: string | null) => ({ userId: userId ?? undefined, chapterId: s.chapterA, actorKind: "applicant" as const });
const status = async (userId: string | null, code: string) =>
  (await as("hub_applicant_rt", applicant(userId), (tx) => tx<{ status: string; department: string | null }[]>`select status, department from hub.invite_status(${hash(code)})`))[0]!;

beforeAll(async () => {
  s = await buildScenario();
  const sql = admin();
  for (const who of ["invitee", "other"]) {
    const [u] = await sql<{ id: string }[]>`insert into hub_auth.users (email) values (${`${who}.${randomUUID().slice(0, 8)}@example.test`}) returning id`;
    await sql`insert into hub.applicant_profiles (user_id, first_name, last_name, age_group, contact_email, privacy_notice_version, privacy_accepted_at)
              values (${u!.id}, ${who}, 'Testperson', '18_plus', ${`${who}.${u!.id.slice(0, 8)}@example.test`}, 'test-v1', now())`;
    if (who === "invitee") invitee = u!.id; else other = u!.id;
  }
  await sql`insert into hub.platform_settings (chapter_id, key, value) values (${s.chapterA}, 'applications_require_invite', 'true')
            on conflict (chapter_id, key) do update set value = excluded.value`;
});
afterAll(async () => closeAll());

describe("application access codes", () => {
  it("are needed to start an application while the chapter requires them", async () => {
    const err = await errorOf(as("hub_applicant_rt", applicant(invitee), (tx) =>
      tx`insert into hub.applications (chapter_id, cycle_id, applicant_user_id, form_version_id) values (${s.chapterA}, ${s.cycleA}, ${invitee}, ${s.formA})`));
    expect(err).toMatch(/row-level security/);
  });

  it("can only be created by the President or coordinator", async () => {
    expect(await errorOf(as("hub_staff_rt", staff(s.users.interviewer1), (tx) =>
      tx`select hub.create_invite(${s.tracks.tutoring}, ${hash(CODE)}, 'Invitee', null, true)`))).toMatch(/not_authorized/);
    await as("hub_staff_rt", staff(s.users.coordinator), (tx) => tx`select hub.create_invite(${s.tracks.tutoring}, ${hash(CODE)}, 'Invitee', null, true)`);
    expect(await status(null, CODE)).toEqual({ status: "ok", department: expect.any(String) });
    expect((await status(null, "WRONG-CODE-0000")).status).toBe("wrong");
  });

  it("starts that department's application for the person who uses it, with an Applicant ID", async () => {
    const [r] = await as("hub_applicant_rt", applicant(invitee), (tx) => tx<{ id: string }[]>`select hub.redeem_invite(${hash(CODE)}) as id`);
    const [app] = await admin()<{ invite_id: string | null; applicant_number: string | null; tracks: string[] }[]>`
      select a.invite_id, a.applicant_number::text, array(select track_id::text from hub.application_choices where application_id = a.id) as tracks
      from hub.applications a where a.id = ${r!.id}`;
    expect(app!.invite_id).not.toBeNull();
    expect(Number(app!.applicant_number)).toBeGreaterThan(0);
    expect(app!.tracks).toEqual([s.tracks.tutoring]);
    // The code fixes the department: the applicant can't change it.
    expect(await errorOf(as("hub_applicant_rt", applicant(invitee), (tx) => tx`delete from hub.application_choices where application_id = ${r!.id}`))).toMatch(/department_set_by_code/);
  });

  it("can't be used by anyone else once used", async () => {
    expect((await status(other, CODE)).status).toBe("used");
    expect(await errorOf(as("hub_applicant_rt", applicant(other), (tx) => tx`select hub.redeem_invite(${hash(CODE)})`))).toMatch(/invite_used/);
    expect((await status(invitee, CODE)).status).toBe("ok");
  });

  it("stops working once the application is submitted", async () => {
    await admin()`update hub.applications set status = 'submitted', submitted_at = now() where applicant_user_id = ${invitee}`;
    expect((await status(invitee, CODE)).status).toBe("used");
    // A second code can't reopen or change an application that's already submitted.
    await as("hub_staff_rt", staff(s.users.coordinator), (tx) => tx`select hub.create_invite(${s.tracks.outreach}, ${hash("SECOND-CODE-0001")}, null, null, true)`);
    expect(await errorOf(as("hub_applicant_rt", applicant(invitee), (tx) => tx`select hub.redeem_invite(${hash("SECOND-CODE-0001")})`))).toMatch(/already_applied/);
    const [tracks] = await admin()<{ tracks: string[] }[]>`
      select array(select c.track_id::text from hub.application_choices c join hub.applications a on a.id = c.application_id where a.applicant_user_id = ${invitee}) as tracks`;
    expect(tracks!.tracks).toEqual([s.tracks.tutoring]);
  });

  it("can be revoked, and expires", async () => {
    await as("hub_staff_rt", staff(s.users.coordinator), (tx) => tx`select hub.create_invite(${s.tracks.outreach}, ${hash("REVOKE-ME-0001")}, null, null, true)`);
    const [inv] = await admin()<{ id: string }[]>`select id from hub.application_invites where code_hash = ${hash("REVOKE-ME-0001")}`;
    await as("hub_staff_rt", staff(s.users.coordinator), (tx) => tx`select hub.revoke_invite(${inv!.id})`);
    expect((await status(other, "REVOKE-ME-0001")).status).toBe("revoked");

    await as("hub_staff_rt", staff(s.users.coordinator), (tx) => tx`select hub.create_invite(${s.tracks.outreach}, ${hash("EXPIRE-ME-0001")}, null, now() + interval '1 day', true)`);
    await admin()`update hub.application_invites set expires_at = now() - interval '1 minute' where code_hash = ${hash("EXPIRE-ME-0001")}`;
    expect((await status(other, "EXPIRE-ME-0001")).status).toBe("expired");
  });

  it("are visible to admins but not to interviewers, and the switch is for leaders only", async () => {
    const seen = await as("hub_staff_rt", staff(s.users.coordinator), (tx) => tx`select id from hub.application_invites`);
    expect(seen.length).toBeGreaterThanOrEqual(3);
    expect(await as("hub_staff_rt", staff(s.users.interviewer1), (tx) => tx`select id from hub.application_invites`)).toEqual([]);
    expect(await errorOf(as("hub_staff_rt", staff(s.users.interviewer1), (tx) => tx`select hub.set_invites_required(false)`))).toMatch(/not_authorized/);
    await as("hub_staff_rt", staff(s.users.president), (tx) => tx`select hub.set_invites_required(false)`);
    // Open again: an applicant without a code can start an application.
    await as("hub_applicant_rt", applicant(other), (tx) =>
      tx`insert into hub.applications (chapter_id, cycle_id, applicant_user_id, form_version_id) values (${s.chapterA}, ${s.cycleA}, ${other}, ${s.formA})`);
  });
});
