import { expect, test } from "@playwright/test";
import { DOMAIN, adminSql, signIn, signInStaffWithMfa } from "./helpers";

const PRIYA = `priya@${DOMAIN}`;
const NOAH = `noah@${DOMAIN}`;

test("a leader can't reach staff pages until the authenticator step is done", async ({ page }) => {
  await signIn(page, PRIYA);
  await expect(page).toHaveURL(/\/hub\/security\/verify/);
  await page.goto("/hub/applicants");
  await expect(page).toHaveURL(/\/hub\/security\/verify/);
  await page.getByLabel("Code").fill("000000");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.locator("#code-error")).toContainText("didn't match");
  await expect(page).toHaveURL(/\/hub\/security\/verify/);
});

test("the President signs in with an authenticator code and can work through recruitment", async ({ page }) => {
  await signInStaffWithMfa(page, PRIYA);
  await expect(page.getByRole("heading", { name: "Hello, Priya" })).toBeVisible();

  await page.goto("/hub/applicants");
  const table = page.getByRole("table");
  await expect(table).toContainText("Avery Chen");
  await expect(table).toContainText("Devon Price");

  await page.goto("/hub/deliberation");
  await page.getByRole("link", { name: "Devon Price" }).click();
  await expect(page.getByRole("heading", { name: "Devon Price" })).toBeVisible();
  // Every outcome form on this page has its own field ids.
  const duplicateIds = await page.evaluate(() => {
    const ids = [...document.querySelectorAll("[id]")].map((el) => el.id);
    return ids.filter((id, i) => ids.indexOf(id) !== i);
  });
  expect(duplicateIds).toEqual([]);

  await page.goto("/hub/organization/settings");
  await expect(page.getByText("Synthetic", { exact: false }).first()).toBeVisible();
  await page.goto("/hub/organization/activity");
  await expect(page.getByRole("table")).toBeVisible();

  const tombstones = await page.request.get("/hub/organization/deletions/tombstones");
  expect(tombstones.status()).toBe(200);
  expect(tombstones.headers()["content-type"]).toContain("text/plain");

  // Lost authenticator: the President resets the coordinator's, which signs them out everywhere.
  await page.goto("/hub/organization/members");
  await page.getByRole("row", { name: /Jordan Lee/ }).getByRole("button", { name: "Reset authenticator" }).click();
  await expect(page.getByText("Authenticator removed and signed out everywhere.", { exact: false })).toBeVisible();
  const sql = adminSql();
  const factors = await sql`select 1 from hub_auth.totp_factors f join hub_auth.users u on u.id = f.user_id where u.email = ${`jordan@${DOMAIN}`}`;
  await sql.end();
  expect(factors).toHaveLength(0);
});

test("an interviewer sees only their own work and can't open admin pages or other applicants", async ({ page }) => {
  await signIn(page, NOAH);
  await expect(page).toHaveURL(/\/hub(\?|$)/);
  await expect(page.getByRole("heading", { name: "Hello, Noah" })).toBeVisible();

  for (const path of ["/hub/applicants", "/hub/organization/members", "/hub/organization/settings", "/hub/decisions"]) {
    await page.goto(path);
    await expect(page, `${path} should be refused`).toHaveURL(/\/hub\?denied=1/);
  }

  // Avery has no interview with Noah, so the database hides the application entirely.
  const sql = adminSql();
  const [avery] = await sql<{ id: string }[]>`
    select a.id from hub.applications a join hub_auth.users u on u.id = a.applicant_user_id where u.email = ${`avery@${DOMAIN}`}`;
  await sql.end();
  const res = await page.goto(`/hub/applicants/${avery!.id}`);
  expect(res?.status()).toBe(404);
  expect((await page.request.get("/hub/organization/deletions/tombstones")).status()).toBe(403);
});

test("the team approves an interview request, and the applicant can then choose a time", async ({ page, browser }) => {
  // Blake's application is submitted; give it a fresh pending request (the suite runs once per browser).
  const sql = adminSql();
  const [blake] = await sql<{ app: string }[]>`
    select a.id as app from hub.applications a join hub_auth.users u on u.id = a.applicant_user_id where u.email = ${`blake@${DOMAIN}`}`;
  await sql.begin(async (tx) => {
    await tx`set local session_replication_role = replica`;
    await tx`delete from hub.interview_requests where application_id = ${blake!.app}`;
    await tx`update hub.applications set stage = 'screening' where id = ${blake!.app}`;
    await tx`insert into hub.interview_requests (chapter_id, application_id, preferred_times, format)
             select chapter_id, id, 'Saturday mornings (synthetic)', 'online' from hub.applications where id = ${blake!.app}`;
  });

  await signInStaffWithMfa(page, `priya@${DOMAIN}`);
  await expect(page.getByText(/interview requests? (is|are) waiting/)).toBeVisible();
  await page.goto("/hub/requests");
  const card = page.locator("section").filter({ hasText: "Saturday mornings (synthetic)" });
  await expect(card).toContainText("Blake Morgan");
  await card.getByRole("button", { name: "Approve and invite to choose a time" }).click();
  await expect(page.getByText("Approved. The applicant was emailed", { exact: false })).toBeVisible();

  const invited = await sql`select 1 from hub.outbound_emails where template = 'interview.invited' and idempotency_key = ${`invited:${blake!.app}`}`;
  await sql.end();
  expect(invited).toHaveLength(1);

  const ctx = await browser.newContext();
  const applicant = await ctx.newPage();
  await signIn(applicant, `blake@${DOMAIN}`);
  await applicant.goto("/portal/interview");
  await expect(applicant.getByRole("heading", { name: "Choose a time" })).toBeVisible();
  await ctx.close();
});

test("admins can change the application form: draft, add and edit questions, publish", async ({ page }) => {
  await signInStaffWithMfa(page, `priya@${DOMAIN}`);
  await page.goto("/hub/application-form");
  await expect(page).toHaveURL(/\/hub\/cycles\/[0-9a-f-]+/);
  const startDraft = page.getByRole("button", { name: "Start a new draft" });
  if (await startDraft.isVisible()) {
    await startDraft.click();
    await expect(page.getByText(/^Draft version \d+$/)).toBeVisible();
  }
  const label = `What STEM topic would you love to teach? (e2e ${Date.now()})`;
  const addForm = page.locator("form").filter({ has: page.locator("#label") });
  await addForm.locator("#label").fill(label);
  await addForm.getByLabel("Required").uncheck();
  await addForm.getByRole("button", { name: "Add question" }).click();
  await expect(page.getByText("Question added.")).toBeVisible();

  const item = page.locator("li").filter({ hasText: label });
  await item.getByText("Edit this question").click();
  await item.getByLabel("Help text").fill("Any subject is fine.");
  await item.getByRole("button", { name: "Save question" }).click();
  await expect(page.getByText("Question saved.")).toBeVisible();

  await page.getByRole("button", { name: /Publish version \d+/ }).click();
  // The draft section goes away once it's live; the panel then says which version is live.
  await expect(page.getByText(/Version \d+ is live/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Start a new draft" })).toBeVisible();

  const sql = adminSql();
  const [q] = await sql<{ help_text: string; required: boolean }[]>`
    select q.help_text, q.required from hub.form_questions q join hub.form_versions v on v.id = q.form_version_id
    where v.status = 'published' and q.label = ${label}`;
  await sql.end();
  expect(q).toEqual({ help_text: "Any subject is fine.", required: false });
});
