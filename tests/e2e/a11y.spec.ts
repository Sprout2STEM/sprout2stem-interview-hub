import { expect, test } from "@playwright/test";
import { DOMAIN, adminSql, expectNoA11yViolations, signIn, signInStaffWithMfa } from "./helpers";

test("public pages pass automated accessibility checks", async ({ page }) => {
  // The sign-up page comes after the age screen.
  await page.goto("/start");
  await page.getByLabel("18 or older").check();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/sign-up/);
  await expectNoA11yViolations(page);
  for (const path of ["/", "/apply", "/start", "/start/not-eligible", "/sign-in", "/forgot-password", "/privacy"]) {
    await page.goto(path);
    await expectNoA11yViolations(page);
  }
});

test("applicant pages pass automated accessibility checks", async ({ page }) => {
  await signIn(page, `casey@${DOMAIN}`);
  await expect(page).toHaveURL(/\/portal/);
  for (const path of ["/portal", "/portal/application", "/portal/interview", "/portal/interview/check", "/portal/decision", "/portal/notifications", "/portal/account"]) {
    await page.goto(path);
    await expectNoA11yViolations(page);
  }
});

test("staff pages pass automated accessibility checks", async ({ page }) => {
  await signInStaffWithMfa(page, `priya@${DOMAIN}`);
  const sql = adminSql();
  const [devon] = await sql<{ id: string }[]>`
    select a.id from hub.applications a join hub_auth.users u on u.id = a.applicant_user_id where u.email = ${`devon@${DOMAIN}`}`;
  const [interview] = await sql<{ id: string }[]>`select id from hub.interviews order by starts_at limit 1`;
  const [cycle] = await sql<{ id: string }[]>`select id from hub.cycles limit 1`;
  await sql.end();
  const paths = [
    "/hub", "/hub/access", "/hub/responses", "/hub/requests", "/hub/meetings", "/hub/applicants", `/hub/applicants/${devon!.id}`, "/hub/interviews", `/hub/interviews/${interview!.id}`,
    "/hub/scheduling", "/hub/deliberation", `/hub/deliberation/${devon!.id}`, "/hub/decisions", "/hub/analytics",
    "/hub/cycles", `/hub/cycles/${cycle!.id}`, "/hub/cycles/new", "/hub/materials",
    "/hub/organization/members", "/hub/organization/outbox", "/hub/organization/deletions", "/hub/organization/activity",
    "/hub/organization/health", "/hub/organization/settings", "/hub/security",
  ];
  for (const path of paths) {
    await page.goto(path);
    await expectNoA11yViolations(page);
  }
});
