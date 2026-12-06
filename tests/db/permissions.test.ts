// Row-level security and grant tests. Each query runs as a real runtime database role with the
// request context set exactly as the application sets it. Nothing here trusts the UI.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, as, closeAll, errorOf } from "../helpers/db";
import { buildScenario, type Scenario } from "../helpers/fixtures";

let s: Scenario;
beforeAll(async () => {
  s = await buildScenario();
});
afterAll(async () => closeAll());

const staffCtx = (userId: string, chapterId?: string) => ({ userId, chapterId: chapterId ?? s.chapterA, actorKind: "staff" as const });
const applicantCtx = (userId: string) => ({ userId, chapterId: s.chapterA, actorKind: "applicant" as const });

describe("applicant isolation", () => {
  it("lets an applicant read only their own application", async () => {
    const rows = await as("hub_applicant_rt", applicantCtx(s.users.applicant1), (tx) => tx`select id from hub.applications`);
    expect(rows.map((r) => r.id)).toEqual([s.apps.app1]);
  });

  it("refuses the internal stage column", async () => {
    const err = await errorOf(as("hub_applicant_rt", applicantCtx(s.users.applicant1), (tx) => tx`select stage from hub.applications`));
    expect(err).toMatch(/permission denied/);
  });

  it.each([
    "scorecards", "criterion_scores", "interview_notes", "application_reviews", "deliberation_entries",
    "decision_proposals", "decision_rationales", "decision_changes", "stage_transitions", "interview_assignments",
    "staff_members", "role_assignments", "audit_events", "conflict_declarations", "outbound_emails",
  ])("denies every applicant query on hub.%s", async (table) => {
    const err = await errorOf(as("hub_applicant_rt", applicantCtx(s.users.applicant1), (tx) => tx.unsafe(`select * from hub.${table} limit 1`)));
    expect(err).toMatch(/permission denied/);
  });

  it("hides unreleased decisions, then shows only the outcome after release", async () => {
    const before = await as("hub_applicant_rt", applicantCtx(s.users.applicant2), (tx) => tx`select id, outcome from hub.decisions`);
    expect(before).toHaveLength(0);
    await admin()`alter table hub.decisions disable trigger decisions_definer_only`;
    await admin()`update hub.decisions set released_at = now() - interval '1 second' where id = ${s.decisionApp2}`;
    await admin()`alter table hub.decisions enable trigger decisions_definer_only`;
    const after = await as("hub_applicant_rt", applicantCtx(s.users.applicant2), (tx) => tx`select id, outcome from hub.decisions`);
    expect(after).toEqual([{ id: s.decisionApp2, outcome: "accept" }]);
    const err = await errorOf(as("hub_applicant_rt", applicantCtx(s.users.applicant2), (tx) => tx`select finalized_by_staff_id from hub.decisions`));
    expect(err).toMatch(/permission denied/);
    const others = await as("hub_applicant_rt", applicantCtx(s.users.applicant1), (tx) => tx`select id from hub.decisions`);
    expect(others).toHaveLength(0);
  });

  it("reports an applicant-safe status instead of internal stages", async () => {
    const [row] = await as("hub_applicant_rt", applicantCtx(s.users.applicant1), (tx) => tx`select hub.applicant_status(${s.apps.app1}) as status`);
    expect(row!.status).toBe("interview_scheduled");
    const [other] = await as("hub_applicant_rt", applicantCtx(s.users.applicant1), (tx) => tx`select hub.applicant_status(${s.apps.app2}) as status`);
    expect(other!.status).toBeNull();
  });

  it("cannot create an application for someone else or change status directly", async () => {
    const err = await errorOf(as("hub_applicant_rt", applicantCtx(s.users.applicant1), (tx) =>
      tx`insert into hub.applications (chapter_id, cycle_id, applicant_user_id, form_version_id)
         values (${s.chapterA}, ${s.cycleA}, ${s.users.applicant3}, ${s.formA})`));
    expect(err).toMatch(/row-level security/);
    const err2 = await errorOf(as("hub_applicant_rt", applicantCtx(s.users.applicant1), (tx) =>
      tx`update hub.applications set status = 'withdrawn' where id = ${s.apps.app1}`));
    expect(err2).toMatch(/permission denied/);
  });

  it("does not show other applicants' profiles or guardian details", async () => {
    const profiles = await as("hub_applicant_rt", applicantCtx(s.users.applicant2), (tx) => tx`select user_id from hub.applicant_profiles`);
    expect(profiles.map((r) => r.user_id)).toEqual([s.users.applicant2]);
    const guardians = await as("hub_applicant_rt", applicantCtx(s.users.applicant2), (tx) => tx`select * from hub.guardian_contacts`);
    expect(guardians).toHaveLength(0);
  });

  it("reveals the meeting link only after admission", async () => {
    await admin()`update hub.interviews set meeting_url_enc = 'enc:test-link' where id = ${s.interview1}`;
    const [row] = await as("hub_applicant_rt", applicantCtx(s.users.applicant1), (tx) => tx`select hub.applicant_meeting_link(${s.interview1}) as link`);
    expect(row!.link).toBeNull();
  });

  it("fails closed when no identity is set", async () => {
    const rows = await as("hub_applicant_rt", { userId: null, chapterId: s.chapterA }, (tx) => tx`select id from hub.applications`);
    expect(rows).toHaveLength(0);
    const staffRows = await as("hub_staff_rt", { userId: null, chapterId: s.chapterA }, (tx) => tx`select id from hub.applications`);
    expect(staffRows).toHaveLength(0);
  });
});

describe("independent scoring", () => {
  it("hides a panelist's submitted scorecard from a colleague who has not submitted", async () => {
    const rows = await as("hub_staff_rt", staffCtx(s.users.interviewer2), (tx) => tx`select id from hub.scorecards`);
    expect(rows.map((r) => r.id)).toEqual([s.scorecards.i2]);
    const scores = await as("hub_staff_rt", staffCtx(s.users.interviewer2), (tx) => tx`select scorecard_id from hub.criterion_scores`);
    expect(new Set(scores.map((r) => r.scorecard_id))).toEqual(new Set([s.scorecards.i2]));
  });

  it("never shows a colleague's unfinished (draft) scorecard, even after submitting", async () => {
    const rows = await as("hub_staff_rt", staffCtx(s.users.interviewer1), (tx) => tx`select id from hub.scorecards`);
    expect(rows.map((r) => r.id)).toEqual([s.scorecards.i1]);
  });

  it("keeps panel notes hidden until the viewer submits, and private notes always author-only", async () => {
    const notesForI2 = await as("hub_staff_rt", staffCtx(s.users.interviewer2), (tx) => tx`select visibility from hub.interview_notes`);
    expect(notesForI2).toHaveLength(0);
    const notesForPresident = await as("hub_staff_rt", staffCtx(s.users.president), (tx) => tx`select visibility from hub.interview_notes`);
    expect(notesForPresident.map((r) => r.visibility)).toEqual(["panel"]);
  });

  it("blocks direct edits to a submitted scorecard", async () => {
    await errorOf(as("hub_staff_rt", staffCtx(s.users.interviewer1), (tx) =>
      tx`update hub.criterion_scores set score = 1 where scorecard_id = ${s.scorecards.i1}`));
    const err = await errorOf(as("hub_staff_rt", staffCtx(s.users.interviewer1), (tx) =>
      tx`update hub.scorecards set status = 'draft' where id = ${s.scorecards.i1}`));
    expect(err).toMatch(/permission denied/);
    const [row] = await admin()`select count(*)::int as n from hub.criterion_scores where scorecard_id = ${s.scorecards.i1} and score = 1`;
    expect(row!.n).toBe(0);
  });

  it("requires evidence for every score before submission", async () => {
    await admin()`alter table hub.criterion_scores disable trigger criterion_score_lock`;
    await admin()`update hub.criterion_scores set evidence = 'too short' where scorecard_id = ${s.scorecards.i2}`;
    await admin()`alter table hub.criterion_scores enable trigger criterion_score_lock`;
    await as("hub_staff_rt", staffCtx(s.users.interviewer2), (tx) => tx`update hub.scorecards set recommendation = 'no' where id = ${s.scorecards.i2}`);
    const err = await errorOf(as("hub_staff_rt", staffCtx(s.users.interviewer2), (tx) => tx`select hub.submit_scorecard(${s.scorecards.i2})`));
    expect(err).toMatch(/criteria need a score and evidence/);
  });

  it("records amendments instead of silent edits", async () => {
    await as("hub_staff_rt", staffCtx(s.users.interviewer1), (tx) =>
      tx`select hub.amend_scorecard(${s.scorecards.i1}, ${tx.json({ scores: [{ criterion_id: s.criteria[0], score: 4, evidence: "Re-read notes: answer was exceptional and specific." }] })}, 'Corrected after reviewing my notes')`);
    const [row] = await admin()`select count(*)::int as n from hub.scorecard_amendments where scorecard_id = ${s.scorecards.i1}`;
    expect(row!.n).toBe(1);
  });
});

describe("staff scoping", () => {
  it("hides an applicant from an interviewer who declared a conflict", async () => {
    const rows = await as("hub_staff_rt", staffCtx(s.users.conflicted), (tx) => tx`select id from hub.applications`);
    expect(rows).toHaveLength(0);
  });

  it("prevents assigning a conflicted interviewer", async () => {
    const err = await errorOf(as("hub_staff_rt", staffCtx(s.users.coordinator), (tx) =>
      tx`insert into hub.interview_assignments (chapter_id, interview_id, staff_member_id) values (${s.chapterA}, ${s.interview1}, ${s.staff.conflicted})`));
    expect(err).toMatch(/conflict_of_interest/);
  });

  it("limits an unassigned interviewer to nothing", async () => {
    const rows = await as("hub_staff_rt", staffCtx(s.users.interviewer3), (tx) => tx`select id from hub.applications`);
    expect(rows).toHaveLength(0);
    const cards = await as("hub_staff_rt", staffCtx(s.users.interviewer3), (tx) => tx`select id from hub.scorecards`);
    expect(cards).toHaveLength(0);
  });

  it("limits a department lead to their department's applicants and evaluations", async () => {
    const apps = await as("hub_staff_rt", staffCtx(s.users.leadTutoring), (tx) => tx`select id from hub.applications`);
    expect(apps.map((r) => r.id)).toEqual([s.apps.app1]);
    const cards = await as("hub_staff_rt", staffCtx(s.users.leadOutreach), (tx) => tx`select id from hub.scorecards`);
    expect(cards).toHaveLength(0);
    const rationale = await as("hub_staff_rt", staffCtx(s.users.leadOutreach), (tx) => tx`select decision_id from hub.decision_rationales`);
    expect(rationale.map((r) => r.decision_id)).toEqual([s.decisionApp2]);
  });

  it("gives the coordinator applications but no evaluation content until the President grants access", async () => {
    const apps = await as("hub_staff_rt", staffCtx(s.users.coordinator), (tx) => tx`select id from hub.applications`);
    expect(apps).toHaveLength(2);
    const before = await as("hub_staff_rt", staffCtx(s.users.coordinator), (tx) => tx`select id from hub.scorecards`);
    expect(before).toHaveLength(0);
    const reviews = await as("hub_staff_rt", staffCtx(s.users.coordinator), (tx) => tx`select id from hub.application_reviews`);
    expect(reviews).toHaveLength(0);

    const denied = await errorOf(as("hub_staff_rt", staffCtx(s.users.coordinator), (tx) =>
      tx`select hub.grant_access(${s.staff.coordinator}, 'evaluations', ${s.cycleA}, 'Self-granting should fail', 24)`));
    expect(denied).toMatch(/not_authorized/);

    await as("hub_staff_rt", staffCtx(s.users.president), (tx) =>
      tx`select hub.grant_access(${s.staff.coordinator}, 'evaluations', ${s.cycleA}, 'Coordinator facilitates deliberation this cycle', 24)`);
    const after = await as("hub_staff_rt", staffCtx(s.users.coordinator), (tx) => tx`select id from hub.scorecards`);
    expect(after.length).toBeGreaterThan(0);
    const [audit] = await admin()`select count(*)::int as n from hub.audit_events where action = 'access.granted' and chapter_id = ${s.chapterA}`;
    expect(audit!.n).toBeGreaterThan(0);
  });

  it("isolates chapters completely", async () => {
    const aRows = await as("hub_staff_rt", staffCtx(s.users.president), (tx) => tx`select chapter_id from hub.applications`);
    expect(aRows.every((r) => r.chapter_id === s.chapterA)).toBe(true);
    const bRows = await as("hub_staff_rt", staffCtx(s.users.presidentB, s.chapterB), (tx) => tx`select id from hub.applications`);
    expect(bRows.map((r) => r.id)).toEqual([s.apps.app3]);
    // A chapter A president who claims chapter B context has no membership there, so sees nothing.
    const spoof = await as("hub_staff_rt", staffCtx(s.users.president, s.chapterB), (tx) => tx`select id from hub.applications`);
    expect(spoof).toHaveLength(0);
    const err = await errorOf(as("hub_staff_rt", staffCtx(s.users.president), (tx) =>
      tx`insert into hub.departments (chapter_id, name, slug) values (${s.chapterB}, 'x', ${"x-" + s.suffix})`));
    expect(err).toMatch(/row-level security/);
  });

  it("stops role escalation by coordinators and presidents", async () => {
    const err = await errorOf(as("hub_staff_rt", staffCtx(s.users.coordinator), (tx) =>
      tx`insert into hub.role_assignments (chapter_id, staff_member_id, role) values (${s.chapterA}, ${s.staff.coordinator}, 'president')`));
    expect(err).toMatch(/row-level security/);
    const err2 = await errorOf(as("hub_staff_rt", staffCtx(s.users.president), (tx) =>
      tx`insert into hub.role_assignments (chapter_id, staff_member_id, role) values (${s.chapterA}, ${s.staff.president}, 'super_admin')`));
    expect(err2).toMatch(/row-level security/);
  });

  it("does not let the jobs role read scores, evidence or notes", async () => {
    const err = await errorOf(as("hub_jobs_rt", { userId: null, chapterId: s.chapterA, actorKind: "system" }, (tx) => tx`select summary from hub.scorecards`));
    expect(err).toMatch(/permission denied/);
    const err2 = await errorOf(as("hub_jobs_rt", { userId: null, chapterId: s.chapterA, actorKind: "system" }, (tx) => tx`select evidence from hub.criterion_scores`));
    expect(err2).toMatch(/permission denied/);
  });
});

describe("decisions", () => {
  it("lets only the President finalize, and blocks silent overwrites", async () => {
    const leadErr = await errorOf(as("hub_staff_rt", staffCtx(s.users.leadTutoring), (tx) =>
      tx`select hub.finalize_decision(${s.apps.app1}, 'accept', ${s.tracks.tutoring}, 'Department lead attempting to finalize', null)`));
    expect(leadErr).toMatch(/not_authorized/);

    const directErr = await errorOf(as("hub_staff_rt", staffCtx(s.users.president), (tx) =>
      tx`update hub.decisions set outcome = 'decline' where id = ${s.decisionApp2}`));
    expect(directErr).toMatch(/permission denied/);

    await as("hub_staff_rt", staffCtx(s.users.president), (tx) =>
      tx`select hub.change_decision(${s.decisionApp2}, 'waitlist', null, 'Capacity reached in outreach this cycle', 'Outreach capacity was reduced after review', 1)`);
    const [change] = await admin()`select before->>'outcome' as before, after->>'outcome' as after from hub.decision_changes where decision_id = ${s.decisionApp2}`;
    expect(change).toEqual({ before: "accept", after: "waitlist" });
    const [notified] = await admin()`select count(*)::int as n from hub.notifications where user_id = ${s.users.applicant2} and kind = 'decision.updated'`;
    expect(notified!.n).toBe(1); // already released earlier in this file, so the applicant is told
  });
});

describe("interview room — two-interviewer rule", () => {
  it("blocks admission until two assigned interviewers are present, and logs overrides", async () => {
    await as("hub_staff_rt", staffCtx(s.users.interviewer1), (tx) => tx`select hub.enter_room(${s.interview1})`);
    const guardian = await errorOf(as("hub_applicant_rt", applicantCtx(s.users.applicant1), (tx) => tx`select hub.enter_room(${s.interview1})`));
    expect(guardian).toMatch(/guardian_ack_required/);
    await admin()`insert into hub.guardian_acknowledgments (applicant_user_id, token_hash, notice_version, expires_at, acknowledged_at, acknowledged_name)
                  values (${s.users.applicant1}, ${"tok-" + s.suffix}, 'test', now() + interval '7 days', now(), 'Guardian Test')`;
    const [entered] = await as("hub_applicant_rt", applicantCtx(s.users.applicant1), (tx) => tx`select hub.enter_room(${s.interview1}) as status`);
    expect(entered!.status).toBe("waiting");

    const one = await errorOf(as("hub_staff_rt", staffCtx(s.users.interviewer1), (tx) => tx`select hub.admit_applicant(${s.interview1})`));
    expect(one).toMatch(/two_interviewer_rule: 1 of 2/);

    const interviewerOverride = await errorOf(as("hub_staff_rt", staffCtx(s.users.interviewer1), (tx) =>
      tx`select hub.override_admission(${s.interview1}, 'Second interviewer is stuck in traffic')`));
    expect(interviewerOverride).toMatch(/not_authorized/);

    const noReason = await errorOf(as("hub_staff_rt", staffCtx(s.users.coordinator), (tx) => tx`select hub.override_admission(${s.interview1}, 'short')`));
    expect(noReason).toMatch(/validation: reason/);

    await as("hub_staff_rt", staffCtx(s.users.interviewer2), (tx) => tx`select hub.enter_room(${s.interview1})`);
    await as("hub_staff_rt", staffCtx(s.users.interviewer1), (tx) => tx`select hub.admit_applicant(${s.interview1})`);
    const [link] = await as("hub_applicant_rt", applicantCtx(s.users.applicant1), (tx) => tx`select hub.applicant_meeting_link(${s.interview1}) as link`);
    expect(link!.link).toBe("enc:test-link");
  });

  it("records a written-reason override and notifies the President", async () => {
    const sql = admin();
    await sql`update hub.room_presence set status = 'waiting', admitted_at = null where interview_id = ${s.interview1} and role = 'applicant'`;
    await sql`update hub.room_presence set last_seen_at = now() - interval '5 minutes' where interview_id = ${s.interview1} and role = 'interviewer'`;
    await as("hub_staff_rt", staffCtx(s.users.coordinator), (tx) =>
      tx`select hub.override_admission(${s.interview1}, 'Second interviewer joining by phone due to an outage')`);
    const [o] = await sql`select present_interviewers, reason from hub.admission_overrides where interview_id = ${s.interview1}`;
    expect(o!.present_interviewers).toBe(0);
    const [n] = await sql`select count(*)::int as n from hub.notifications where user_id = ${s.users.president} and kind = 'room.override'`;
    expect(n!.n).toBe(1);
  });
});

describe("integrity and launch safety", () => {
  it("refuses direct deletion of decisions and scorecards, even by the table owner", async () => {
    const err = await errorOf(admin().begin(async (tx) => {
      await tx`set local role hub_owner`;
      await tx`alter table hub.decisions no force row level security`;
      await tx`delete from hub.decisions where id = ${s.decisionApp2}`;
    }));
    expect(err).toMatch(/immutable/);
    const err2 = await errorOf(admin()`delete from hub.criterion_scores where scorecard_id = ${s.scorecards.i1}`);
    expect(err2).toMatch(/immutable/);
  });

  it("makes the activity log append-only for every runtime role", async () => {
    const err = await errorOf(as("hub_staff_rt", staffCtx(s.users.superAdmin), (tx) => tx`delete from hub.audit_events`));
    expect(err).toMatch(/permission denied/);
    const err2 = await errorOf(admin()`update hub.audit_events set action = 'tampered' where chapter_id = ${s.chapterA}`);
    expect(err2).toMatch(/immutable/);
  });

  it("will not open a cycle without President approval or, in real-data mode, adviser approval", async () => {
    const [created] = await admin()`insert into hub.cycles (chapter_id, name, slug) values (${s.chapterA}, 'Unapproved', ${"unapproved-" + s.suffix}) returning id`;
    const id = created!.id as string;
    const err = await errorOf(as("hub_staff_rt", staffCtx(s.users.coordinator), (tx) => tx`update hub.cycles set status = 'open' where id = ${id}`));
    expect(err).toMatch(/President must approve/);
    await as("hub_staff_rt", staffCtx(s.users.president), (tx) => tx`select hub.approve_cycle(${id})`);
    await admin()`insert into hub.platform_settings (chapter_id, key, value) values (${s.chapterA}, 'data_mode', '"real"')`;
    const err2 = await errorOf(as("hub_staff_rt", staffCtx(s.users.coordinator), (tx) => tx`update hub.cycles set status = 'open' where id = ${id}`));
    expect(err2).toMatch(/adult adviser approval/);
    await admin()`delete from hub.platform_settings where chapter_id = ${s.chapterA} and key = 'data_mode'`;
  });
});

describe("tombstone export and authenticator reset", () => {
  it("lets only the President or a Super Admin export tombstones", async () => {
    await admin()`insert into hub.deletion_tombstones (subject_hash) values (${"a".repeat(64)}) on conflict do nothing`;
    const rows = await as("hub_staff_rt", staffCtx(s.users.president), (tx) => tx`select subject_hash from hub.list_tombstones()`);
    expect(rows.map((r) => r.subject_hash)).toContain("a".repeat(64));
    for (const who of [s.users.coordinator, s.users.leadTutoring, s.users.interviewer1]) {
      const err = await errorOf(as("hub_staff_rt", staffCtx(who), (tx) => tx`select * from hub.list_tombstones()`));
      expect(err).toMatch(/Only the President or a Super Admin/);
    }
    const err = await errorOf(as("hub_applicant_rt", applicantCtx(s.users.applicant1), (tx) => tx`select * from hub.list_tombstones()`));
    expect(err).toMatch(/permission denied/);
  });

  it("lets the President reset another staff member's authenticator, but not their own or another chapter's", async () => {
    await admin()`insert into hub_auth.totp_factors (user_id, secret_enc, confirmed_at) values (${s.users.coordinator}, 'x', now()) on conflict (user_id) do nothing`;
    await admin()`insert into hub_auth.sessions (user_id, token_hash, expires_at, idle_timeout_seconds) values (${s.users.coordinator}, ${"t" + s.suffix}, now() + interval '1 hour', 3600)`;

    const denied = await errorOf(as("hub_staff_rt", staffCtx(s.users.coordinator), (tx) => tx`select hub.reset_staff_mfa(${s.staff.leadTutoring})`));
    expect(denied).toMatch(/Only the President or a Super Admin/);
    const self = await errorOf(as("hub_staff_rt", staffCtx(s.users.president), (tx) => tx`select hub.reset_staff_mfa(${s.staff.president})`));
    expect(self).toMatch(/can't reset your own/);
    const otherChapter = await errorOf(as("hub_staff_rt", staffCtx(s.users.president), (tx) => tx`select hub.reset_staff_mfa(${s.staff.presidentB})`));
    expect(otherChapter).toMatch(/not found/);

    await as("hub_staff_rt", staffCtx(s.users.president), (tx) => tx`select hub.reset_staff_mfa(${s.staff.coordinator})`);
    const [factor] = await admin()`select 1 from hub_auth.totp_factors where user_id = ${s.users.coordinator}`;
    expect(factor).toBeUndefined();
    const live = await admin()`select 1 from hub_auth.sessions where user_id = ${s.users.coordinator} and revoked_at is null`;
    expect(live).toHaveLength(0);
    const [logged] = await admin()`select action from hub.audit_events where action = 'security.totp_reset' and target_id = ${s.staff.coordinator}`;
    expect(logged?.action).toBe("security.totp_reset");
  });
});
