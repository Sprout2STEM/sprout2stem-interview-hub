import { expect, test, type Page } from "@playwright/test";
import { DEMO_ACCOUNT_PASSWORD, DOMAIN, adminSql, resetRateLimits, shownCode, signIn, signUp } from "./helpers";

async function storedCounts() {
  const sql = adminSql();
  const [row] = await sql<{ users: number; profiles: number; audit: number; codes: number }[]>`
    select (select count(*)::int from hub_auth.users) as users,
           (select count(*)::int from hub.applicant_profiles) as profiles,
           (select count(*)::int from hub.audit_events) as audit,
           (select count(*)::int from hub_auth.email_codes) as codes`;
  await sql.end();
  return row;
}

async function createProfile(page: Page, first: string, last: string) {
  await page.getByLabel("First name").fill(first);
  await page.getByLabel("Last name").fill(last);
  await page.getByLabel(/I've read the privacy notice/).check();
  await page.getByRole("button", { name: "Save and continue" }).click();
  await expect(page).toHaveURL(/\/portal(\?|$)/);
}

test("an applicant under 13 is turned away and nothing about them is stored", async ({ page, context }) => {
  const before = await storedCounts();
  await page.goto("/start");
  await page.getByLabel("Under 13").check();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/start\/not-eligible$/);
  await expect(page.getByText("We haven't saved anything you entered.")).toBeVisible();
  expect((await context.cookies()).map((c) => c.name)).toEqual([]);
  expect(await storedCounts()).toEqual(before);
});

test("a new applicant creates an account, applies, and requests an interview, which reaches the team", async ({ page }) => {
  const sql = adminSql();
  await sql`insert into hub.platform_settings (chapter_id, key, value) select id, 'notification_emails', ${sql.json(["team@example.org", "president@example.org"])} from hub.chapters
            on conflict (chapter_id, key) do update set value = excluded.value`;
  const email = `e2e.applicant.${Date.now()}@${DOMAIN}`;
  await signUp(page, email);
  await createProfile(page, "Jamie", "Rivera");

  await page.goto("/portal/application");
  await page.getByRole("button", { name: "Start application" }).click();
  await page.getByLabel(/Tutoring & Mentoring/).check();
  await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
  await page.getByLabel(/Curriculum Design/).check();
  await page.getByRole("button", { name: "Move Curriculum Design up" }).click();
  await expect(page.locator("ol > li").first()).toContainText("Curriculum Design");
  await page.getByLabel("Why do you want to join Sprout2STEM?").fill("I want to help younger students enjoy science. (Synthetic e2e answer.)");
  await page.getByLabel("Tell us about something you've built, taught or organized.").fill("I ran a weekend coding club. (Synthetic.)");
  await page.getByLabel("How many hours a week could you give?").selectOption("3–4 hours");
  await page.getByLabel("Which subjects would you feel comfortable tutoring, and for which ages?").fill("Algebra for middle schoolers. (Synthetic.)");
  await page.getByLabel("Describe a hands-on activity that made something click for you.").fill("Building a paper bridge. (Synthetic.)");
  await page.getByLabel("Describe a hands-on activity that made something click for you.").blur();
  await expect(page.getByText("All changes saved")).toBeVisible();
  await page.getByRole("button", { name: "Submit application" }).click();
  await expect(page.getByText("Your application is submitted.")).toBeVisible();

  // Next step: the interview request, which goes to the admin portal and the team's addresses.
  await page.getByRole("link", { name: "Next: request an interview" }).click();
  await page.getByLabel("When are you available?").fill("Weekday evenings after 5 PM (synthetic)");
  await page.getByLabel("How would you like to interview?").selectOption("online");
  await page.getByRole("button", { name: "Send interview request" }).click();
  await expect(page.getByText(/Interview request sent/).first()).toBeVisible();
  await page.goto("/portal");
  await expect(page.getByText("Interview request sent")).toBeVisible();
  await expect(page.getByText(/Released together/)).toHaveCount(0);

  const emails = await sql<{ to_email: string; template: string }[]>`
    select e.to_email, e.template from hub.outbound_emails e
    join hub.interview_requests r on e.idempotency_key in ('interview-request-received:' || r.id, 'interview-request:' || r.id || ':' || e.to_email)
    join hub.applications a on a.id = r.application_id join hub_auth.users u on u.id = a.applicant_user_id
    where u.email = ${email}`;
  const choices = await sql<{ name: string }[]>`
    select d.name from hub.application_choices c join hub.tracks t on t.id = c.track_id join hub.departments d on d.id = t.department_id
    join hub.applications a on a.id = c.application_id join hub_auth.users u on u.id = a.applicant_user_id where u.email = ${email} order by c.rank`;
  await sql.end();
  expect(emails.map((e) => `${e.template} → ${e.to_email}`).sort()).toEqual([
    `interview.request_received → ${email}`, "interview.request_team → president@example.org", "interview.request_team → team@example.org",
  ]);
  expect(choices.map((c) => c.name)).toEqual(["Curriculum Design", "Tutoring & Mentoring"]);
});

test("an applicant aged 13 to 17 must give a parent or guardian contact", async ({ page }) => {
  await signUp(page, `e2e.teen.${Date.now()}@${DOMAIN}`, "13 to 17");
  await page.getByLabel("First name").fill("Sky");
  await page.getByLabel("Last name").fill("Ito");
  await page.getByLabel(/I've read the privacy notice/).check();
  await page.getByRole("button", { name: "Save and continue" }).click();
  await expect(page).toHaveURL(/\/portal\/welcome/);
  await expect(page.locator("#guardian_name-error")).toBeVisible();
  const guardianEmail = `guardian.e2e.${Date.now()}@${DOMAIN}`;
  await page.getByLabel("Their name").fill("Robin Ito");
  await page.getByLabel("Their email").fill(guardianEmail);
  await page.getByLabel(/I've read the privacy notice/).check();
  await page.getByRole("button", { name: "Save and continue" }).click();
  await expect(page).toHaveURL(/\/portal(\?|$)/);

  // The parent's email goes out straight away (in this test setup, "manual" means the queue processed
  // it at once), not at the next scheduled job run.
  const sql = adminSql();
  const statuses = async () => (await sql<{ status: string }[]>`
    select status from hub.outbound_emails where template = 'guardian.request' and to_email = ${guardianEmail}`).map((r) => r.status);
  await expect.poll(statuses, { timeout: 10_000 }).toEqual(["manual"]);

  // Asking again straight away doesn't send the parent a second copy.
  await page.getByRole("button", { name: "Send the email again" }).click();
  await expect(page.getByText(/less than two minutes ago/)).toBeVisible();
  expect(await statuses()).toEqual(["manual"]);
  await sql.end();
});

test("sign-in says exactly what's wrong, and repeated guessing is locked out", async ({ page }) => {
  await resetRateLimits();
  await page.goto("/sign-in");
  // Each attempt waits for its own answer (the form clears the password when the server replies).
  const attempt = async (email: string, password: string) => {
    await page.getByLabel("Email address").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByLabel("Password", { exact: true })).toHaveValue("");
  };
  await attempt(`devon@${DOMAIN}`, "not-the-password");
  await expect(page.getByText("That password is wrong.", { exact: false })).toBeVisible();
  await attempt(`nobody.here@${DOMAIN}`, DEMO_ACCOUNT_PASSWORD);
  await expect(page.getByText("There's no account with that email address.", { exact: false })).toBeVisible();
  await attempt("not-an-email", DEMO_ACCOUNT_PASSWORD);
  await expect(page.getByText("Enter a valid email address", { exact: false })).toBeVisible();
  // An account that exists but never set a password (like a staff account made before passwords).
  const noPassword = `no.password.yet@${DOMAIN}`;
  const sql = adminSql();
  await sql`insert into hub_auth.users (email) values (${noPassword}) on conflict (email) do update set password_hash = null`;
  await attempt(noPassword, DEMO_ACCOUNT_PASSWORD);
  await expect(page.getByText("This account doesn't have a password yet.", { exact: false })).toBeVisible();
  await sql`delete from hub_auth.users where email = ${noPassword}`;
  await sql.end();
  for (let i = 0; i < 11; i++) await attempt(`blake@${DOMAIN}`, `guess-${i}`);
  await expect(page.getByText("Too many sign-in attempts.", { exact: false })).toBeVisible();
  // Even the right password is refused until the window passes.
  await attempt(`blake@${DOMAIN}`, DEMO_ACCOUNT_PASSWORD);
  await expect(page.getByText("Too many sign-in attempts.", { exact: false })).toBeVisible();
  await resetRateLimits();
});

test("\"Show password\" reveals what's in the password box and hides it again", async ({ page }) => {
  await page.goto("/sign-in");
  const box = page.getByLabel("Password", { exact: true });
  await box.fill("what-did-i-type");
  await expect(box).toHaveAttribute("type", "password");
  await page.getByLabel("Show password").check();
  await expect(box).toHaveAttribute("type", "text");
  await expect(box).toHaveValue("what-did-i-type");
  await page.getByLabel("Show password").uncheck();
  await expect(box).toHaveAttribute("type", "password");
});

test("an expired verification code is refused, and a resent code signs in", async ({ page }) => {
  await resetRateLimits();
  await page.goto("/sign-in");
  await page.getByLabel("Email address").fill(`riley@${DOMAIN}`);
  await page.getByLabel("Password", { exact: true }).fill(DEMO_ACCOUNT_PASSWORD);
  await page.getByRole("button", { name: "Continue" }).click();
  const first = await shownCode(page);
  await expect(page.getByText(/Code expires in 0:\d\d/)).toBeVisible();
  // Jump past the one-minute window.
  const sql = adminSql();
  await sql`update hub_auth.email_codes set expires_at = now() - interval '1 second' where email = ${`riley@${DOMAIN}`} and consumed_at is null`;
  await sql.end();
  await page.getByLabel("Verification code").fill(first);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("That code has expired.", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Resend verification code" }).click();
  const second = await shownCode(page);
  expect(second).not.toBe(first);
  await page.getByLabel("Verification code").fill(second);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/portal/);
});

test("forgot password: a code, then a new password; the old one stops working", async ({ page }) => {
  await resetRateLimits();
  const email = `quinn@${DOMAIN}`;
  await page.goto("/sign-in");
  await page.getByRole("link", { name: "Forgot your password?" }).click();
  // The sign-in page has an "Email address" field too: wait for the reset page before typing.
  await expect(page.getByRole("heading", { name: "Reset your password" })).toBeVisible();
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Send me a code" }).click();
  await page.getByLabel("Verification code").fill(await shownCode(page));
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("New password", { exact: true }).fill("a brand new demo password");
  await page.getByLabel("Confirm new password").fill("a brand new demo password");
  await page.getByLabel("Show passwords").check();
  await expect(page.getByLabel("Confirm new password")).toHaveAttribute("type", "text");
  await page.getByRole("button", { name: "Save new password" }).click();
  await expect(page).toHaveURL(/\/sign-in\?reset=1/);
  await expect(page.getByText("Your password was changed.", { exact: false })).toBeVisible();

  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(DEMO_ACCOUNT_PASSWORD);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("That password is wrong.", { exact: false })).toBeVisible();
  await signIn(page, email, "a brand new demo password");
  await expect(page).toHaveURL(/\/portal/);
});

test("signing up with an email that already has an account says so", async ({ page }) => {
  await resetRateLimits();
  await page.goto("/start");
  await page.getByLabel("18 or older").check();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Email address").fill(`devon@${DOMAIN}`);
  await page.getByLabel("Password", { exact: true }).fill("another long password");
  await page.getByLabel("Confirm password").fill("another long password");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("An account with this email already exists.", { exact: false })).toBeVisible();
});

test("applicants can't open staff pages", async ({ page }) => {
  await signIn(page, `devon@${DOMAIN}`);
  await page.goto("/hub/applicants");
  await expect(page).toHaveURL(/\/portal/);
  const res = await page.request.get("/hub/applicants/export", { maxRedirects: 0 });
  expect(res.status()).not.toBe(200);
});

test("submitting straight after typing the last answer saves it first", async ({ page }) => {
  const email = `e2e.quick.${Date.now()}@${DOMAIN}`;
  await signUp(page, email);
  await createProfile(page, "Quinn", "Quick");
  await page.goto("/portal/application");
  await page.getByRole("button", { name: "Start application" }).click();
  await page.getByLabel(/Tutoring & Mentoring/).check();
  await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
  await page.getByLabel("Why do you want to join Sprout2STEM?").fill("To help younger students. (Synthetic.)");
  await page.getByLabel("Tell us about something you've built, taught or organized.").fill("A study group. (Synthetic.)");
  await page.getByLabel("How many hours a week could you give?").selectOption("1–2 hours");
  const last = "Geometry for sixth graders. (Synthetic, typed just before submitting.)";
  await page.getByLabel("Which subjects would you feel comfortable tutoring, and for which ages?").fill(last);
  await page.getByRole("button", { name: "Submit application" }).click(); // no waiting for autosave
  await expect(page.getByText("Your application is submitted.")).toBeVisible();

  const sql = adminSql();
  const [row] = await sql<{ value: string }[]>`
    select aa.value #>> '{}' as value from hub.application_answers aa
    join hub.form_questions q on q.id = aa.question_id join hub.applications a on a.id = aa.application_id
    join hub_auth.users u on u.id = a.applicant_user_id
    where u.email = ${email} and q.label = 'Which subjects would you feel comfortable tutoring, and for which ages?'`;
  await sql.end();
  expect(row?.value).toBe(last);
});
