// Synthetic test scenario. All names and emails are invented; nothing here is real applicant data.
import { randomUUID } from "node:crypto";
import { admin } from "./db";

type Id = string;

export interface Scenario {
  suffix: string;
  orgId: Id;
  chapterA: Id;
  chapterB: Id;
  dept: { tutoring: Id; outreach: Id; bDept: Id };
  users: Record<
    | "superAdmin" | "president" | "coordinator" | "leadTutoring" | "leadOutreach"
    | "interviewer1" | "interviewer2" | "interviewer3" | "conflicted" | "presidentB"
    | "applicant1" | "applicant2" | "applicant3",
    Id
  >;
  staff: Record<"superAdmin" | "president" | "coordinator" | "leadTutoring" | "leadOutreach" | "interviewer1" | "interviewer2" | "interviewer3" | "conflicted" | "presidentB", Id>;
  cycleA: Id;
  cycleB: Id;
  tracks: { tutoring: Id; outreach: Id; bTrack: Id };
  formA: Id;
  questions: { common: Id; tutoring: Id };
  rubric: Id;
  criteria: [Id, Id];
  kit: Id;
  apps: { app1: Id; app2: Id; app3: Id };
  interview1: Id;
  scorecards: { i1: Id; i2: Id };
  decisionApp2: Id;
}

export async function buildScenario(): Promise<Scenario> {
  const sql = admin();
  const suffix = randomUUID().slice(0, 8);
  const s = {} as Scenario;
  s.suffix = suffix;

  const user = async (label: string) => {
    const [row] = await sql<{ id: Id }[]>`insert into hub_auth.users (email) values (${`${label}.${suffix}@example.test`}) returning id`;
    return row!.id;
  };

  [{ id: s.orgId }] = await sql<{ id: Id }[]>`insert into hub.organizations (name, slug) values ('Sprout2STEM (test)', ${"org-" + suffix}) returning id`;
  [{ id: s.chapterA }] = await sql<{ id: Id }[]>`insert into hub.chapters (organization_id, name, slug) values (${s.orgId}, 'Chapter A', ${"a-" + suffix}) returning id`;
  [{ id: s.chapterB }] = await sql<{ id: Id }[]>`insert into hub.chapters (organization_id, name, slug) values (${s.orgId}, 'Chapter B', ${"b-" + suffix}) returning id`;

  const dept = async (chapter: Id, slug: string) =>
    (await sql<{ id: Id }[]>`insert into hub.departments (chapter_id, name, slug) values (${chapter}, ${slug}, ${slug}) returning id`)[0]!.id;
  s.dept = { tutoring: await dept(s.chapterA, "tutoring"), outreach: await dept(s.chapterA, "outreach"), bDept: await dept(s.chapterB, "b-dept") };

  s.users = {} as Scenario["users"];
  s.staff = {} as Scenario["staff"];
  const staffDefs: [keyof Scenario["staff"], Id, string, Id | null][] = [];
  for (const k of ["superAdmin", "president", "coordinator", "leadTutoring", "leadOutreach", "interviewer1", "interviewer2", "interviewer3", "conflicted", "presidentB"] as const) {
    s.users[k] = await user(k.toLowerCase());
  }
  for (const k of ["applicant1", "applicant2", "applicant3"] as const) s.users[k] = await user(k);

  const addStaff = async (k: keyof Scenario["staff"], chapter: Id, roles: [string, Id | null][]) => {
    const [row] = await sql<{ id: Id }[]>`
      insert into hub.staff_members (chapter_id, user_id, display_name, email, confidentiality_ack_at)
      values (${chapter}, ${s.users[k]}, ${k + " Tester"}, ${`${k.toLowerCase()}.${suffix}@example.test`}, now()) returning id`;
    s.staff[k] = row!.id;
    for (const [role, d] of roles) {
      await sql`insert into hub.role_assignments (chapter_id, staff_member_id, role, department_id) values (${chapter}, ${row!.id}, ${role}, ${d})`;
    }
  };
  await addStaff("superAdmin", s.chapterA, [["super_admin", null]]);
  await addStaff("president", s.chapterA, [["president", null]]);
  await addStaff("coordinator", s.chapterA, [["coordinator", null]]);
  await addStaff("leadTutoring", s.chapterA, [["department_lead", s.dept.tutoring]]);
  await addStaff("leadOutreach", s.chapterA, [["department_lead", s.dept.outreach]]);
  await addStaff("interviewer1", s.chapterA, [["interviewer", s.dept.tutoring]]);
  await addStaff("interviewer2", s.chapterA, [["interviewer", s.dept.tutoring]]);
  await addStaff("interviewer3", s.chapterA, [["interviewer", s.dept.outreach]]);
  await addStaff("conflicted", s.chapterA, [["interviewer", s.dept.tutoring]]);
  await addStaff("presidentB", s.chapterB, [["president", null]]);
  void staffDefs;

  // Materials: one published rubric with two criteria and a kit.
  [{ id: s.rubric }] = await sql<{ id: Id }[]>`insert into hub.rubrics (chapter_id, department_id, name) values (${s.chapterA}, ${s.dept.tutoring}, 'Tutoring rubric') returning id`;
  const c1 = (await sql<{ id: Id }[]>`insert into hub.rubric_criteria (chapter_id, rubric_id, name, position) values (${s.chapterA}, ${s.rubric}, 'Communication', 1) returning id`)[0]!.id;
  const c2 = (await sql<{ id: Id }[]>`insert into hub.rubric_criteria (chapter_id, rubric_id, name, position) values (${s.chapterA}, ${s.rubric}, 'Teamwork', 2) returning id`)[0]!.id;
  s.criteria = [c1, c2];
  for (const c of s.criteria) {
    for (const level of [1, 2, 3, 4]) {
      await sql`insert into hub.rubric_levels (chapter_id, criterion_id, level, descriptor) values (${s.chapterA}, ${c}, ${level}, ${"Level " + level})`;
    }
  }
  await sql`update hub.rubrics set status = 'published' where id = ${s.rubric}`;
  [{ id: s.kit }] = await sql<{ id: Id }[]>`insert into hub.kits (chapter_id, department_id, name, status) values (${s.chapterA}, ${s.dept.tutoring}, 'Tutoring kit', 'published') returning id`;

  // Cycles (approved and open; data mode defaults to synthetic, which the launch gate allows).
  [{ id: s.cycleA }] = await sql<{ id: Id }[]>`
    insert into hub.cycles (chapter_id, name, slug, status, approved_at, max_department_choices)
    values (${s.chapterA}, 'Spring (test)', ${"spring-" + suffix}, 'open', now(), 2) returning id`;
  [{ id: s.cycleB }] = await sql<{ id: Id }[]>`
    insert into hub.cycles (chapter_id, name, slug, status, approved_at) values (${s.chapterB}, 'B cycle', ${"bcycle-" + suffix}, 'open', now()) returning id`;
  const track = async (chapter: Id, cycle: Id, d: Id, withMaterials: boolean) =>
    (await sql<{ id: Id }[]>`
      insert into hub.tracks (chapter_id, cycle_id, department_id, name, kit_id, rubric_id)
      values (${chapter}, ${cycle}, ${d}, 'Track', ${withMaterials ? s.kit : null}, ${withMaterials ? s.rubric : null}) returning id`)[0]!.id;
  s.tracks = { tutoring: await track(s.chapterA, s.cycleA, s.dept.tutoring, true), outreach: await track(s.chapterA, s.cycleA, s.dept.outreach, false), bTrack: await track(s.chapterB, s.cycleB, s.dept.bDept, false) };

  [{ id: s.formA }] = await sql<{ id: Id }[]>`insert into hub.form_versions (chapter_id, cycle_id, version) values (${s.chapterA}, ${s.cycleA}, 1) returning id`;
  s.questions = {
    common: (await sql<{ id: Id }[]>`insert into hub.form_questions (chapter_id, form_version_id, position, kind, label) values (${s.chapterA}, ${s.formA}, 1, 'long_text', 'Why Sprout2STEM?') returning id`)[0]!.id,
    tutoring: (await sql<{ id: Id }[]>`insert into hub.form_questions (chapter_id, form_version_id, track_id, position, kind, label) values (${s.chapterA}, ${s.formA}, ${s.tracks.tutoring}, 2, 'short_text', 'Favourite subject') returning id`)[0]!.id,
  };
  await sql`update hub.form_versions set status = 'published', published_at = now() where id = ${s.formA}`;
  const formB = (await sql<{ id: Id }[]>`insert into hub.form_versions (chapter_id, cycle_id, version, status) values (${s.chapterB}, ${s.cycleB}, 1, 'published') returning id`)[0]!.id;

  // Applicants.
  const profile = async (u: Id, first: string, age: string) =>
    sql`insert into hub.applicant_profiles (user_id, first_name, last_name, age_group, contact_email, privacy_notice_version, privacy_accepted_at)
        values (${u}, ${first}, 'Testperson', ${age}, ${first.toLowerCase() + "." + suffix + "@example.test"}, 'test-v1', now())`;
  await profile(s.users.applicant1, "Avery", "13_17");
  await profile(s.users.applicant2, "Blake", "18_plus");
  await profile(s.users.applicant3, "Casey", "18_plus");
  await sql`insert into hub.guardian_contacts (applicant_user_id, name_enc, email_enc, email_hash) values (${s.users.applicant1}, 'enc:name', 'enc:email', 'hash')`;

  const app = async (chapter: Id, cycle: Id, form: Id, u: Id, stage: string) =>
    (await sql<{ id: Id }[]>`
      insert into hub.applications (chapter_id, cycle_id, applicant_user_id, form_version_id, status, stage, submitted_at)
      values (${chapter}, ${cycle}, ${u}, ${form}, 'submitted', ${stage}, now()) returning id`)[0]!.id;
  s.apps = {
    app1: await app(s.chapterA, s.cycleA, s.formA, s.users.applicant1, "interview"),
    app2: await app(s.chapterA, s.cycleA, s.formA, s.users.applicant2, "deliberation"),
    app3: await app(s.chapterB, s.cycleB, formB, s.users.applicant3, "new"),
  };
  await sql`insert into hub.application_choices (chapter_id, application_id, track_id, rank) values (${s.chapterA}, ${s.apps.app1}, ${s.tracks.tutoring}, 1)`;
  await sql`insert into hub.application_choices (chapter_id, application_id, track_id, rank) values (${s.chapterA}, ${s.apps.app2}, ${s.tracks.outreach}, 1)`;
  await sql`insert into hub.application_choices (chapter_id, application_id, track_id, rank) values (${s.chapterB}, ${s.apps.app3}, ${s.tracks.bTrack}, 1)`;
  await sql`insert into hub.application_answers (chapter_id, application_id, question_id, value) values (${s.chapterA}, ${s.apps.app1}, ${s.questions.common}, ${sql.json("I love teaching math.")})`;
  await sql`insert into hub.conflict_declarations (chapter_id, staff_member_id, application_id, category) values (${s.chapterA}, ${s.staff.conflicted}, ${s.apps.app1}, 'close_friend')`;

  // Interview for applicant 1 (now-ish so the room is open), panel = interviewer1 (lead) + interviewer2.
  [{ id: s.interview1 }] = await sql<{ id: Id }[]>`
    insert into hub.interviews (chapter_id, cycle_id, application_id, track_id, starts_at, ends_at, mode, kit_id, rubric_id)
    values (${s.chapterA}, ${s.cycleA}, ${s.apps.app1}, ${s.tracks.tutoring}, now() + interval '5 minutes', now() + interval '45 minutes', 'online', ${s.kit}, ${s.rubric})
    returning id`;
  await sql`insert into hub.interview_assignments (chapter_id, interview_id, staff_member_id, role) values (${s.chapterA}, ${s.interview1}, ${s.staff.interviewer1}, 'lead')`;
  await sql`insert into hub.interview_assignments (chapter_id, interview_id, staff_member_id, role) values (${s.chapterA}, ${s.interview1}, ${s.staff.interviewer2}, 'panelist')`;

  const scorecard = async (staffId: Id, submitted: boolean) => {
    const id = (await sql<{ id: Id }[]>`
      insert into hub.scorecards (chapter_id, interview_id, staff_member_id, rubric_id, status, recommendation, submitted_at)
      values (${s.chapterA}, ${s.interview1}, ${staffId}, ${s.rubric}, ${submitted ? "submitted" : "draft"},
              ${submitted ? "yes" : null}, ${submitted ? new Date() : null})
      returning id`)[0]!.id;
    for (const c of s.criteria) {
      await sql`insert into hub.criterion_scores (chapter_id, scorecard_id, criterion_id, score, evidence) values (${s.chapterA}, ${id}, ${c}, 3, 'Gave a specific, well-explained example.')`;
    }
    return id;
  };
  s.scorecards = { i1: await scorecard(s.staff.interviewer1, true), i2: await scorecard(s.staff.interviewer2, false) };

  await sql`insert into hub.interview_notes (chapter_id, interview_id, author_staff_id, visibility, body) values
    (${s.chapterA}, ${s.interview1}, ${s.staff.interviewer1}, 'private', 'Private reminder for myself'),
    (${s.chapterA}, ${s.interview1}, ${s.staff.interviewer1}, 'panel', 'Shared panel note')`;
  await sql`insert into hub.application_reviews (chapter_id, application_id, track_id, reviewer_staff_id, recommendation, note)
            values (${s.chapterA}, ${s.apps.app1}, ${s.tracks.tutoring}, ${s.staff.leadTutoring}, 'advance', 'Strong written answers overall.')`;
  await sql`insert into hub.deliberation_entries (chapter_id, application_id, summary, author_staff_id)
            values (${s.chapterA}, ${s.apps.app1}, 'Panel agreed the evidence was strong.', ${s.staff.president})`;

  // An unreleased decision for applicant 2.
  [{ id: s.decisionApp2 }] = await sql<{ id: Id }[]>`
    insert into hub.decisions (chapter_id, cycle_id, application_id, track_id, outcome, finalized_by_staff_id)
    values (${s.chapterA}, ${s.cycleA}, ${s.apps.app2}, ${s.tracks.outreach}, 'accept', ${s.staff.president}) returning id`;
  await sql`insert into hub.decision_rationales (decision_id, chapter_id, rationale) values (${s.decisionApp2}, ${s.chapterA}, 'Consistently strong evidence across criteria.')`;

  return s;
}
