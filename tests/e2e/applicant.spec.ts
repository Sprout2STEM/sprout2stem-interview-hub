import { expect, test } from "@playwright/test";
import { DOMAIN, adminSql, resetRateLimits, signIn } from "./helpers";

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

test("an applicant can create a profile, fill in the application and submit it", async ({ page }) => {
  const email = `e2e.applicant.${Date.now()}@${DOMAIN}`;
  await page.goto("/start");
  await page.getByLabel("18 or older").check();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/sign-in/);
  await signIn(page, email, "");

  await expect(page).toHaveURL(/\/portal\/welcome/);
  await page.getByLabel("First name").fill("Jamie");
  await page.getByLabel("Last name").fill("Rivera");
  await page.getByLabel(/I've read the privacy notice/).check();
  await page.getByRole("button", { name: "Save and continue" }).click();
  await expect(page).toHaveURL(/\/portal(\?|$)/);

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

  const submit = page.getByRole("button", { name: "Submit application" });
  await expect(submit).toBeEnabled();
  await submit.click();
  await expect(page.getByText("Your application is submitted.")).toBeVisible();

  await page.goto("/portal");
  await expect(page.getByText(/^Submitted /)).toBeVisible();

  // The first choice is stored in the order the applicant set.
  const sql = adminSql();
  const choices = await sql<{ name: string; rank: number }[]>`
    select d.name, c.rank from hub.application_choices c join hub.tracks t on t.id = c.track_id join hub.departments d on d.id = t.department_id
    join hub.applications a on a.id = c.application_id join hub_auth.users u on u.id = a.applicant_user_id
    where u.email = ${email} order by c.rank`;
  await sql.end();
  expect(choices.map((c) => c.name)).toEqual(["Curriculum Design", "Tutoring & Mentoring"]);
});

test("an applicant aged 13 to 17 must give a parent or guardian contact", async ({ page }) => {
  const email = `e2e.teen.${Date.now()}@${DOMAIN}`;
  await page.goto("/start");
  await page.getByLabel("13 to 17").check();
  await page.getByRole("button", { name: "Continue" }).click();
  await signIn(page, email, "");
  await expect(page).toHaveURL(/\/portal\/welcome/);
  await page.getByLabel("First name").fill("Sky");
  await page.getByLabel("Last name").fill("Ito");
  await page.getByLabel(/I've read the privacy notice/).check();
  await page.getByRole("button", { name: "Save and continue" }).click();
  await expect(page).toHaveURL(/\/portal\/welcome/);
  await expect(page.locator("#guardian_name-error")).toBeVisible();

  await page.getByLabel("Their name").fill("Robin Ito");
  await page.getByLabel("Their email").fill(`guardian.e2e.${Date.now()}@${DOMAIN}`);
  await page.getByLabel(/I've read the privacy notice/).check();
  await page.getByRole("button", { name: "Save and continue" }).click();
  await expect(page).toHaveURL(/\/portal(\?|$)/);
});

test("applicants can't open staff pages", async ({ page }) => {
  await signIn(page, `devon@${DOMAIN}`);
  await page.goto("/hub/applicants");
  await expect(page).toHaveURL(/\/portal/);
  const res = await page.request.get("/hub/applicants/export", { maxRedirects: 0 });
  expect(res.status()).not.toBe(200);
});

test("sign-in codes are rate-limited per email address", async ({ page }) => {
  await resetRateLimits();
  const email = `e2e.ratelimit.${Date.now()}@${DOMAIN}`;
  for (let i = 0; i < 5; i++) {
    await page.goto("/sign-in");
    await page.getByLabel("Email address").fill(email);
    await page.getByRole("button", { name: "Send me a code" }).click();
    await expect(page.getByText(/so the code is shown here/)).toBeVisible();
  }
  await page.goto("/sign-in");
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Send me a code" }).click();
  await expect(page.getByText("Too many codes were requested.", { exact: false })).toBeVisible();
  await resetRateLimits();
});

test("submitting straight after typing the last answer saves it first", async ({ page }) => {
  const email = `e2e.quick.${Date.now()}@${DOMAIN}`;
  await page.goto("/start");
  await page.getByLabel("18 or older").check();
  await page.getByRole("button", { name: "Continue" }).click();
  await signIn(page, email, "");
  await page.getByLabel("First name").fill("Quinn");
  await page.getByLabel("Last name").fill("Quick");
  await page.getByLabel(/I've read the privacy notice/).check();
  await page.getByRole("button", { name: "Save and continue" }).click();
  await expect(page).toHaveURL(/\/portal(\?|$)/);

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
