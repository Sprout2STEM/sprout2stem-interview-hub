import { expect, test } from "@playwright/test";
import { DOMAIN, adminSql, resetRateLimits, shownCode, signInStaffWithMfa } from "./helpers";

const PRIYA = `priya@${DOMAIN}`;

test("an application password opens one department's application, and the submission reaches the team and the responses page", async ({ browser }) => {
  test.slow(); // two people, a sign-up and a submission
  const last = `Code${Date.now().toString(36)}`; // unique per run: the suite shares one database across browsers
  const sql = adminSql();
  await sql`insert into hub.platform_settings (chapter_id, key, value) select id, 'notification_emails', ${sql.json(["team@example.org", "president@example.org"])} from hub.chapters
            on conflict (chapter_id, key) do update set value = excluded.value`;

  // The President generates a password for Tutoring & Mentoring.
  const adminCtx = await browser.newContext();
  const admin = await adminCtx.newPage();
  await signInStaffWithMfa(admin, PRIYA);
  await admin.goto("/hub/access");
  await admin.getByLabel("Department").selectOption({ label: "Tutoring & Mentoring" });
  await admin.getByLabel(/Who is it for/).fill("Robin (synthetic)");
  await admin.getByRole("button", { name: "Generate application password" }).click();
  const code = (await admin.getByTestId("new-code").textContent())!.trim();
  expect(code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  await expect(admin.getByText(`2. Enter this application password: ${code}`)).toBeVisible();
  // Only a hash of it is kept.
  const [kept] = await sql<{ n: number }[]>`select count(*)::int as n from hub.application_invites where code_hash = ${code} or label like ${"%" + code + "%"}`;
  expect(kept!.n).toBe(0);

  // A new applicant enters it (any capitals and spacing), creates an account, and lands in that department's form.
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await resetRateLimits();
  await page.goto("/apply");
  await page.getByLabel("Application password").fill("WRON-GCOD-E222");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("That application password isn't right.")).toBeVisible();
  await page.getByLabel("Application password").fill(code.toLowerCase().replace(/-/g, " "));
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("This password opens the Tutoring & Mentoring application.")).toBeVisible();
  await page.getByRole("link", { name: "Create my account" }).click();
  await page.getByLabel("18 or older").check();
  await page.getByRole("button", { name: "Continue" }).click();
  const email = `e2e.code.${Date.now()}@${DOMAIN}`;
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill("my long e2e password");
  await page.getByLabel("Confirm password").fill("my long e2e password");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Verification code").fill(await shownCode(page));
  await page.getByRole("button", { name: "Create my account" }).click();
  await expect(page).toHaveURL(/\/portal\/welcome/);
  await page.getByLabel("First name").fill("Robin");
  await page.getByLabel("Last name").fill(last);
  await page.getByLabel("Grade").selectOption("10th grade");
  await page.getByLabel(/I've read the privacy notice/).check();
  await page.getByRole("button", { name: "Save and continue" }).click();

  await expect(page).toHaveURL(/\/portal\/application\?opened=1/);
  await expect(page.getByText("Your Tutoring & Mentoring application is ready.")).toBeVisible();
  await expect(page.getByText("Set by your application password.")).toBeVisible();
  await expect(page.getByText(/Applicant ID S2S-\d{4,}/)).toBeVisible();
  await expect(page.getByLabel(/Curriculum Design/)).toHaveCount(0); // no department picker
  await page.getByLabel("Why do you want to join Sprout2STEM?").fill("I love helping younger students with math. (Synthetic e2e answer.)");
  await page.getByLabel("Tell us about something you've built, taught or organized.").fill("A homework club at my library. (Synthetic.)");
  await page.getByLabel("How many hours a week could you give?").selectOption("3–4 hours");
  await page.getByLabel("Which subjects would you feel comfortable tutoring, and for which ages?").fill("Pre-algebra for grades 5 to 7. (Synthetic.)");
  await page.getByLabel("Which subjects would you feel comfortable tutoring, and for which ages?").blur();
  await expect(page.getByText("All changes saved")).toBeVisible();
  await page.getByRole("button", { name: "Submit application" }).click();
  await expect(page.getByText("Your application is submitted.")).toBeVisible();

  // Someone else can't use the same password.
  const otherCtx = await browser.newContext();
  const other = await otherCtx.newPage();
  await other.goto("/apply");
  await other.getByLabel("Application password").fill(code);
  await other.getByRole("button", { name: "Continue" }).click();
  await expect(other.getByText("This application password has already been used.")).toBeVisible();

  // The team was emailed, with the Applicant ID, grade and department.
  const [app] = await sql<{ id: string; n: string }[]>`
    select a.id, a.applicant_number::text as n from hub.applications a join hub_auth.users u on u.id = a.applicant_user_id where u.email = ${email}`;
  const team = await sql<{ to_email: string; subject: string; body_text: string }[]>`
    select to_email, subject, body_text from hub.outbound_emails where idempotency_key like ${`application-submitted-team:${app!.id}:%`} order by to_email`;
  expect(team.map((e) => e.to_email)).toEqual(["president@example.org", "team@example.org"]);
  expect(team[0]!.subject).toBe(`New application: Robin ${last} (Tutoring & Mentoring)`);
  expect(team[0]!.body_text).toContain(`Applicant ID: S2S-${app!.n.padStart(4, "0")}`);
  expect(team[0]!.body_text).toContain("Grade: 10th grade");

  // The answers are under Application responses → Tutoring & Mentoring, and the password shows as used.
  const [dept] = await sql<{ id: string }[]>`select id from hub.departments where slug = 'tutoring'`;
  await sql.end();
  await admin.goto(`/hub/responses?department=${dept!.id}`);
  const card = admin.locator("details", { hasText: `Robin ${last}` });
  await card.getByText("Read answers").click();
  await expect(card.getByText("Pre-algebra for grades 5 to 7. (Synthetic.)")).toBeVisible();
  await expect(card.getByText("Tutoring & Mentoring questions")).toBeVisible();
  await admin.goto("/hub/access");
  await expect(admin.getByRole("row").filter({ hasText: `Robin ${last}` }).getByText("Submitted", { exact: true })).toBeVisible();
  await Promise.all([adminCtx.close(), ctx.close(), otherCtx.close()]);
});
