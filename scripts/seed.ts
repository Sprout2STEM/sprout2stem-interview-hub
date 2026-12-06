// Seeds SYNTHETIC demo data for local development. Every person, email and answer here is invented.
// Refuses to run against production.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import postgres from "postgres";
import { loadEnv, requireEnv } from "./lib/env";

loadEnv();
if (process.env.APP_ENV === "production") {
  console.error("Refusing to seed demo data in production.");
  process.exit(1);
}
const { encryptField } = await import("../src/lib/crypto");
const { generateTotpSecret } = await import("../src/lib/auth/totp");
const { hashPassword } = await import("../src/lib/auth/password");
const { DEMO_ACCOUNT_PASSWORD } = await import("../src/lib/constants");
// Every invented account shares the public demo password (synthetic data only).
const demoPasswordHash = await hashPassword(DEMO_ACCOUNT_PASSWORD);

const sql = postgres(requireEnv("DATABASE_URL_ADMIN"), { max: 1, onnotice: () => {} });
const slug = process.env.DEFAULT_CHAPTER_SLUG ?? "sprout2stem";
const DOMAIN = "demo.sprout2stem.test";
const day = 86_400_000;
const at = (days: number, hour: number, minute = 0) => {
  const d = new Date(Date.now() + days * day);
  d.setUTCHours(hour, minute, 0, 0);
  return d;
};

const [{ id: orgId }] = await sql<[{ id: string }]>`insert into hub.organizations (name, slug) values ('Sprout2STEM', 'sprout2stem') returning id`;
const [{ id: chapter }] = await sql<[{ id: string }]>`
  insert into hub.chapters (organization_id, name, slug, timezone) values (${orgId}, 'Sprout2STEM', ${slug}, 'America/New_York') returning id`;
await sql`insert into hub.platform_settings (chapter_id, key, value) values
  (${chapter}, 'data_mode', '"synthetic"'),
  (${chapter}, 'support_contact', '"recruitment@example.invalid"')`;

// Departments, competencies, question bank, kits and rubrics.
const departments = [
  ["tutoring", "Tutoring & Mentoring", "Lead small-group STEM sessions for younger students and help them build confidence."],
  ["curriculum", "Curriculum Design", "Design hands-on activities and lesson plans that make science and math feel real."],
  ["outreach", "Outreach & Events", "Plan community events, partner with schools and bring new students into Sprout2STEM."],
  ["communications", "Communications", "Tell Sprout2STEM's story through writing, design and social media."],
] as const;
const dept: Record<string, string> = {};
for (const [s, name, desc] of departments) {
  dept[s] = (await sql<[{ id: string }]>`insert into hub.departments (chapter_id, name, slug, description) values (${chapter}, ${name}, ${s}, ${desc}) returning id`)[0]!.id;
}
const comp: Record<string, string> = {};
for (const [name, desc] of [
  ["Communication", "Explains ideas clearly and listens well."],
  ["Teamwork", "Works well with others and shares credit."],
  ["Curiosity", "Asks questions and enjoys figuring things out."],
  ["Reliability", "Follows through on commitments."],
]) {
  comp[name!] = (await sql<[{ id: string }]>`insert into hub.competencies (chapter_id, name, description) values (${chapter}, ${name!}, ${desc!}) returning id`)[0]!.id;
}

const coreQuestions = [
  ["Communication", "Tell us about a time you explained something difficult to someone. How did you know they understood?"],
  ["Teamwork", "Describe a group project where things didn't go to plan. What was your part in getting it back on track?"],
  ["Curiosity", "What's something in science, technology, engineering or math you've learned on your own recently?"],
  ["Reliability", "Tell us about a commitment you kept even when it became inconvenient."],
] as const;

const levelText: Record<string, string[]> = {
  Communication: ["Answer is unclear or off-topic.", "Some clear points, but hard to follow.", "Clear, organized and checks for understanding.", "Exceptionally clear; adapts to the listener with a specific example."],
  Teamwork: ["Describes only what others did or blames others.", "Example is vague; own role unclear.", "Specific example with a clear description of their own part.", "Specific example, clear part, and reflects on what they would change."],
  Curiosity: ["No example of self-directed learning.", "General interest without a specific example.", "Specific example of learning something independently.", "Specific example and explains how it changed what they do."],
  Reliability: ["No example, or example shows commitments dropped.", "Example lacks detail.", "Specific example of following through.", "Specific example, explains trade-offs and how they communicated."],
};

async function materialsFor(deptSlug: string, extraPrompt: string) {
  const items: string[] = [];
  for (const [c, prompt] of coreQuestions) {
    items.push((await sql<[{ id: string }]>`insert into hub.questions (chapter_id, competency_id, prompt, guidance) values (${chapter}, ${comp[c]!}, ${prompt}, 'Listen for a specific example and the applicant''s own role.') returning id`)[0]!.id);
  }
  items.push((await sql<[{ id: string }]>`insert into hub.questions (chapter_id, department_id, competency_id, prompt, guidance) values (${chapter}, ${dept[deptSlug]!}, ${comp.Curiosity!}, ${extraPrompt}, 'Department-specific question.') returning id`)[0]!.id);
  const [{ id: kit }] = await sql<[{ id: string }]>`insert into hub.kits (chapter_id, department_id, name, duration_minutes) values (${chapter}, ${dept[deptSlug]!}, ${departments.find((d) => d[0] === deptSlug)![1] + " interview kit"}, 40) returning id`;
  for (const [i, q] of items.entries()) await sql`insert into hub.kit_items (chapter_id, kit_id, question_id, position, minutes) values (${chapter}, ${kit}, ${q}, ${i + 1}, ${i === items.length - 1 ? 8 : 7})`;
  await sql`update hub.kits set status = 'published' where id = ${kit}`;
  const [{ id: rubric }] = await sql<[{ id: string }]>`insert into hub.rubrics (chapter_id, department_id, name) values (${chapter}, ${dept[deptSlug]!}, ${departments.find((d) => d[0] === deptSlug)![1] + " rubric"}) returning id`;
  for (const [i, c] of ["Communication", "Teamwork", "Curiosity", "Reliability"].entries()) {
    const [{ id: crit }] = await sql<[{ id: string }]>`insert into hub.rubric_criteria (chapter_id, rubric_id, competency_id, name, description, position) values (${chapter}, ${rubric}, ${comp[c]!}, ${c}, '', ${i + 1}) returning id`;
    for (const [lvl, text] of levelText[c]!.entries()) await sql`insert into hub.rubric_levels (chapter_id, criterion_id, level, descriptor) values (${chapter}, ${crit}, ${lvl + 1}, ${text})`;
  }
  await sql`update hub.rubrics set status = 'published' where id = ${rubric}`;
  return { kit, rubric };
}
const materials: Record<string, { kit: string; rubric: string }> = {
  tutoring: await materialsFor("tutoring", "A seventh grader says they're 'just bad at math'. What would you do in your first session together?"),
  curriculum: await materialsFor("curriculum", "Sketch a 30-minute activity that teaches density using things found in a kitchen."),
  outreach: await materialsFor("outreach", "How would you convince a school that has never heard of us to host an event?"),
  communications: await materialsFor("communications", "Pick one recent Sprout2STEM-style event. How would you tell its story in three posts?"),
};

// Cycle (approved, open; synthetic mode satisfies the launch gate).
const [{ id: cycle }] = await sql<[{ id: string }]>`
  insert into hub.cycles (chapter_id, name, slug, description, status, opens_at, closes_at, interviews_start, interviews_end,
                          decision_release_at, max_department_choices, approved_at)
  values (${chapter}, 'Spring 2027 recruitment (demo)', 'spring-2027-demo',
          'We''re recruiting students who want to teach, design and organize STEM programs for younger students.',
          'open', ${at(-7, 12)}, ${at(21, 23, 59)}, ${at(-3, 12)}, ${at(35, 23)}, null, 4, now()) returning id`;
const track: Record<string, string> = {};
for (const [s] of departments) {
  track[s] = (await sql<[{ id: string }]>`
    insert into hub.tracks (chapter_id, cycle_id, department_id, name, kit_id, rubric_id, capacity)
    values (${chapter}, ${cycle}, ${dept[s]!}, ${departments.find((d) => d[0] === s)![1]}, ${materials[s]!.kit}, ${materials[s]!.rubric}, 4) returning id`)[0]!.id;
}
const [{ id: form }] = await sql<[{ id: string }]>`insert into hub.form_versions (chapter_id, cycle_id, version) values (${chapter}, ${cycle}, 1) returning id`;
const q = async (pos: number, kind: string, label: string, help: string, trackId: string | null, required = true, options: string[] = [], max: number | null = null) =>
  (await sql<[{ id: string }]>`insert into hub.form_questions (chapter_id, form_version_id, track_id, position, kind, label, help_text, required, options, max_length)
                               values (${chapter}, ${form}, ${trackId}, ${pos}, ${kind}, ${label}, ${help}, ${required}, ${sql.json(options)}, ${max}) returning id`)[0]!.id;
const qWhy = await q(1, "long_text", "Why do you want to join Sprout2STEM?", "A few sentences is plenty.", null, true, [], 1500);
const qExp = await q(2, "long_text", "Tell us about something you've built, taught or organized.", "It doesn't need to be STEM-related.", null, true, [], 1500);
const qHours = await q(3, "single_choice", "How many hours a week could you give?", "", null, true, ["1–2 hours", "3–4 hours", "5 or more hours"]);
await q(4, "url", "Link to anything you'd like to share", "A project, portfolio or writing sample.", null, false, [], 500);
await q(10, "long_text", "Which subjects would you feel comfortable tutoring, and for which ages?", "", track.tutoring!, true, [], 800);
await q(11, "long_text", "Describe a hands-on activity that made something click for you.", "", track.curriculum!, true, [], 800);
await q(12, "yes_no", "Are you comfortable speaking to groups of 20 or more people?", "", track.outreach!, true);
await q(13, "url", "Link to something you've written or designed", "", track.communications!, false, [], 500);
await sql`update hub.form_versions set status = 'published', published_at = now() where id = ${form}`;

// Staff (synthetic) with roles. Leadership roles get demo TOTP factors.
const accounts: string[] = [];
async function staff(first: string, last: string, roles: [string, string | null][]) {
  const email = `${first.toLowerCase()}@${DOMAIN}`;
  const [{ id: userId }] = await sql<[{ id: string }]>`insert into hub_auth.users (email, password_hash, password_changed_at, email_verified_at) values (${email}, ${demoPasswordHash}, now(), now()) returning id`;
  const [{ id }] = await sql<[{ id: string }]>`insert into hub.staff_members (chapter_id, user_id, display_name, email, confidentiality_ack_at) values (${chapter}, ${userId}, ${first + " " + last}, ${email}, now()) returning id`;
  for (const [role, d] of roles) await sql`insert into hub.role_assignments (chapter_id, staff_member_id, role, department_id) values (${chapter}, ${id}, ${role}, ${d})`;
  let secret = "";
  if (roles.some(([r]) => r !== "interviewer")) {
    secret = generateTotpSecret();
    await sql`insert into hub_auth.totp_factors (user_id, secret_enc, confirmed_at) values (${userId}, ${encryptField(secret)}, now())`;
  }
  accounts.push(`${email.padEnd(40)} ${roles.map(([r]) => r).join(", ").padEnd(28)} ${secret ? `TOTP secret: ${secret}` : ""}`);
  return { id, userId };
}
const sam = await staff("Sam", "Rivera", [["super_admin", null]]);
const priya = await staff("Priya", "Shah", [["president", null]]);
const jordan = await staff("Jordan", "Lee", [["coordinator", null]]);
const marcus = await staff("Marcus", "Okafor", [["department_lead", dept.tutoring!]]);
const elena = await staff("Elena", "Garcia", [["department_lead", dept.outreach!]]);
const interviewers = [
  await staff("Noah", "Kim", [["interviewer", dept.tutoring!]]),
  await staff("Maya", "Patel", [["interviewer", dept.tutoring!]]),
  await staff("Leo", "Nguyen", [["interviewer", null]]),
  await staff("Ava", "Johnson", [["interviewer", dept.outreach!]]),
  await staff("Ethan", "Brown", [["interviewer", null]]),
];
void sam; void elena; void priya;

// Availability for the next two weeks (weekday evenings) and in-person location.
const [{ id: room }] = await sql<[{ id: string }]>`insert into hub.locations (chapter_id, name, details) values (${chapter}, 'Community library — Room B', 'Second floor, signed "Sprout2STEM interviews".') returning id`;
for (const person of [marcus, ...interviewers]) {
  for (let d = 1; d <= 14; d++) {
    await sql`insert into hub.availability (chapter_id, cycle_id, staff_member_id, starts_at, ends_at, mode)
              values (${chapter}, ${cycle}, ${person.id}, ${at(d, 21)}, ${at(d, 24)}, 'either')`;
  }
}
// Generate bookable online slots for Tutoring as the coordinator would.
await sql.begin(async (tx) => {
  await tx`select set_config('app.user_id', ${jordan.userId}, true), set_config('app.chapter_id', ${chapter}, true), set_config('app.actor_kind', 'staff', true)`;
  await tx`select hub.generate_slots(${track.tutoring!}, ${at(2, 21)}, ${at(9, 24)}, 'online', null, 10)`;
  await tx`select hub.generate_slots(${track.outreach!}, ${at(3, 21)}, ${at(3, 24)}, 'in_person', ${room}, 10)`;
});

// Synthetic applicants in different stages.
async function applicant(first: string, last: string, age: "13_17" | "18_plus", choices: string[], stage: string, status = "submitted") {
  const email = `${first.toLowerCase()}@${DOMAIN}`;
  const [{ id: userId }] = await sql<[{ id: string }]>`insert into hub_auth.users (email, password_hash, password_changed_at, email_verified_at) values (${email}, ${demoPasswordHash}, now(), now()) returning id`;
  await sql`insert into hub.applicant_profiles (user_id, first_name, last_name, age_group, contact_email, school, grade_level, privacy_notice_version, privacy_accepted_at)
            values (${userId}, ${first}, ${last}, ${age}, ${email}, 'Westfield High School (fictional)', ${age === "13_17" ? "10th grade" : "College or university"}, 'draft-2026-12', now())`;
  if (age === "13_17") {
    const gEmail = `guardian.${first.toLowerCase()}@${DOMAIN}`;
    await sql`insert into hub.guardian_contacts (applicant_user_id, name_enc, email_enc, email_hash) values (${userId}, ${encryptField("Pat " + last)}, ${encryptField(gEmail)}, 'demo')`;
    await sql`insert into hub.guardian_acknowledgments (applicant_user_id, token_hash, notice_version, expires_at, acknowledged_at, acknowledged_name)
              values (${userId}, ${"demo-" + userId}, 'draft-2026-12', now() + interval '7 days', now(), ${"Pat " + last})`;
  }
  const [{ id: app }] = await sql<[{ id: string }]>`
    insert into hub.applications (chapter_id, cycle_id, applicant_user_id, form_version_id, status, stage, submitted_at)
    values (${chapter}, ${cycle}, ${userId}, ${form}, ${status}, ${stage}, ${status === "submitted" ? new Date(Date.now() - 3 * day) : null}) returning id`;
  for (const [i, c] of choices.entries()) await sql`insert into hub.application_choices (chapter_id, application_id, track_id, rank) values (${chapter}, ${app}, ${track[c]!}, ${i + 1})`;
  await sql`insert into hub.application_answers (chapter_id, application_id, question_id, value) values
    (${chapter}, ${app}, ${qWhy}, ${sql.json(`I want to help younger students see that science is something they can do. (Synthetic answer for ${first}.)`)}),
    (${chapter}, ${app}, ${qExp}, ${sql.json("I organized a weekend robotics club at my library for six middle schoolers. (Synthetic.)")}),
    (${chapter}, ${app}, ${qHours}, ${sql.json("3–4 hours")})`;
  return { userId, app };
}
await applicant("Avery", "Chen", "13_17", ["tutoring", "curriculum"], "new");
await applicant("Blake", "Morgan", "18_plus", ["outreach"], "screening");
const riley = await applicant("Riley", "Brooks", "13_17", ["tutoring"], "interview");
const casey = await applicant("Casey", "Diaz", "18_plus", ["tutoring", "communications"], "interview");
const devon = await applicant("Devon", "Price", "18_plus", ["tutoring"], "deliberation");
await applicant("Quinn", "Taylor", "18_plus", ["curriculum"], "new", "draft");
void riley;

// Casey: interview booked tomorrow evening (online). Devon: interview completed yesterday with two submitted scorecards.
async function interview(app: string, starts: Date, status: string, panel: { id: string }[]) {
  const [{ id }] = await sql<[{ id: string }]>`
    insert into hub.interviews (chapter_id, cycle_id, application_id, track_id, starts_at, ends_at, mode, kit_id, rubric_id, status, meeting_url_enc)
    values (${chapter}, ${cycle}, ${app}, ${track.tutoring!}, ${starts}, ${new Date(starts.getTime() + 40 * 60_000)}, 'online',
            ${materials.tutoring!.kit}, ${materials.tutoring!.rubric}, ${status}, ${encryptField("https://meet.google.com/abc-defg-hij")}) returning id`;
  for (const [i, p] of panel.entries()) await sql`insert into hub.interview_assignments (chapter_id, interview_id, staff_member_id, role) values (${chapter}, ${id}, ${p.id}, ${i === 0 ? "lead" : "panelist"})`;
  return id;
}
await interview(casey.app, at(1, 22), "scheduled", [interviewers[0]!, interviewers[1]!]);
const devonInterview = await interview(devon.app, at(-1, 22), "completed", [interviewers[0]!, interviewers[2]!]);
const criteria = await sql<{ id: string; name: string }[]>`select id, name from hub.rubric_criteria where rubric_id = ${materials.tutoring!.rubric} order by position`;
for (const [p, scores, rec] of [[interviewers[0]!, [3, 4, 3, 3], "yes"], [interviewers[2]!, [2, 3, 4, 2], "no"]] as const) {
  const [{ id: sc }] = await sql<[{ id: string }]>`
    insert into hub.scorecards (chapter_id, interview_id, staff_member_id, rubric_id, status, recommendation, summary, submitted_at)
    values (${chapter}, ${devonInterview}, ${p.id}, ${materials.tutoring!.rubric}, 'submitted', ${rec}, 'Synthetic summary written for the demo.', now() - interval '20 hours') returning id`;
  for (const [i, c] of criteria.entries()) {
    await sql`insert into hub.criterion_scores (chapter_id, scorecard_id, criterion_id, score, evidence)
              values (${chapter}, ${sc}, ${c.id}, ${scores[i]!}, ${`Synthetic evidence for ${c.name}: gave a specific example and described their own role.`})`;
  }
}

// Draft privacy notices — clearly marked as awaiting adult adviser review.
const applicantNotice = `## Who we are
Sprout2STEM is a student-led STEM organization. This notice explains what the Interview Hub collects when you apply, why, and what you can do about it.

## What we collect
- Your name, preferred name, optional pronouns, email, school and grade.
- Your age group (13–17 or 18+). We do not ask for your date of birth.
- Your application answers and department choices.
- Interview times, attendance, and the notes and scores interviewers write.
- For applicants under 18: a parent or guardian's name and email.
- Optional accommodation requests.

We do not collect home addresses, phone numbers or demographic information. Interviews are not recorded.

## Who can see it
- **You** can see your profile, application, interview details and your decision once it's released.
- **Interviewers** see the applications of people they are assigned to interview.
- **Department leads** see applicants who chose their department.
- **The recruitment coordinator** manages applications and scheduling but does not see interview scores unless the President gives temporary access.
- **The President** makes final decisions and can see the full record.

Interviewer notes, scores and discussions are never shown to applicants.

## Services we use
The Hub runs on outside services for hosting, the database and email. Online interviews take place in Google Meet. We don't sell your information or use it for anything except recruitment.

## How long we keep it (provisional)
These periods are proposals waiting for review by an adult adviser:
- Applications that are never submitted: 30 days after the deadline.
- Applications and evaluations of people who are not accepted: 6 months after decisions are released.
- Encrypted backups: deleted 30 days after they are made.

## Your choices
You can withdraw your application at any time from your account page. You can also ask us to delete your data; we'll do it within 30 days.

## Contact
Questions? Email recruitment@example.invalid.`;
await sql`insert into hub.privacy_notices (chapter_id, version, audience, title, body_md) values
  (${chapter}, 'draft-2026-12', 'applicant', 'Privacy notice for applicants', ${applicantNotice}),
  (${chapter}, 'draft-2026-12', 'teen', 'Privacy notice for applicants aged 13–17', ${applicantNotice + "\n\n## If you're under 18\nWe'll email a parent or guardian to explain how interviews work. They need to acknowledge it before your interview. This does not give them access to your application."}),
  (${chapter}, 'draft-2026-12', 'guardian', 'Information for parents and guardians', ${"## About the interview\nInterviews last about 40 minutes. Two student interviewers are always present, so your child is never interviewed one-on-one. Interviews are online in Google Meet or in person at a public location. Interviews are not recorded.\n\n" + applicantNotice})`;

await sql`insert into hub.retention_policies (chapter_id, data_class, description, keep_days) values
  (${chapter}, 'unsubmitted_drafts', 'Applications never submitted', 30),
  (${chapter}, 'private_notes', 'Interviewers'' private notes after decisions are released', 30),
  (${chapter}, 'declined_evaluations', 'Applications and evaluations of applicants not accepted', 183),
  (${chapter}, 'operational_logs', 'Attendance, device checks and email logs', 90),
  (${chapter}, 'audit_log', 'Activity log entries', 730)`;

await sql.end();
const accountsFile = process.env.SEED_ACCOUNTS_FILE ?? ".local/demo-accounts.txt";
mkdirSync(path.dirname(accountsFile), { recursive: true });
const text = ["Synthetic demo accounts (sign in with the email; the code appears on screen in development):", ...accounts,
  "", "Applicants: avery, blake, riley, casey, devon, quinn @" + DOMAIN].join("\n");
writeFileSync(accountsFile, text + "\n");
console.log(text);
console.log(`\nSaved to ${accountsFile} (not committed). Get a current TOTP code with: npm run dev:totp -- <email>`);
