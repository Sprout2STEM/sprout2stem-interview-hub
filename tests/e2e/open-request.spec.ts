import { expect, test, type Page } from "@playwright/test";
import { DOMAIN, adminSql, resetRateLimits } from "./helpers";

const uniqueEmail = (tag: string) => `${tag}.${Date.now()}.${Math.floor(Math.random() * 1e6)}@${DOMAIN}`;

async function requestCount(email?: string): Promise<number> {
  const sql = adminSql();
  const [row] = email
    ? await sql<{ n: number }[]>`select count(*)::int as n from hub.open_requests where email = ${email}`
    : await sql<{ n: number }[]>`select count(*)::int as n from hub.open_requests`;
  await sql.end();
  return row!.n;
}

/** Answers every question shown for the chosen department, by its field name (q_<id>). */
async function answerQuestions(page: Page, trackId: string) {
  const sql = adminSql();
  const qs = await sql<{ id: string; kind: string }[]>`
    select fq.id, fq.kind from hub.form_questions fq
    join hub.form_versions fv on fv.id = fq.form_version_id join hub.cycles c on c.id = fv.cycle_id
    where fv.status = 'published' and c.status = 'open' and (fq.track_id is null or fq.track_id = ${trackId})
    order by fq.position`;
  await sql.end();
  for (const q of qs) {
    const field = page.locator(`[name="q_${q.id}"]`);
    if (q.kind === "single_choice") await field.selectOption({ index: 1 });
    else if (q.kind === "multi_choice") await field.first().check();
    else if (q.kind === "yes_no") await page.locator(`[name="q_${q.id}"][value="yes"]`).check();
    else if (q.kind === "url") await field.fill("https://example.com/me");
    else await field.fill("A test answer.");
  }
}

async function startForm(page: Page, age: "13 to 17" | "18 or older" = "18 or older") {
  await resetRateLimits();
  await page.goto("/apply");
  await page.getByLabel(age).check();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "Request an interview" })).toBeVisible();
}

async function fillDetails(page: Page, email: string): Promise<string> {
  await page.getByLabel("First name").fill("Robin");
  await page.getByLabel("Last name").fill("Testperson");
  await page.getByLabel("Email address", { exact: true }).fill(email);
  await page.getByLabel("Grade").fill("10");
  await page.getByLabel("When are you free for an interview?").fill("Weekday evenings after 6");
  await page.getByLabel("Department").selectOption({ index: 1 });
  const trackId = await page.getByLabel("Department").inputValue();
  await answerQuestions(page, trackId);
  await page.getByLabel(/I've read the privacy notice/).check();
  return trackId;
}

test("under 13 is turned away and nothing is stored", async ({ page }) => {
  const before = await requestCount();
  await page.goto("/apply");
  await page.getByLabel("Under 13").check();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/apply\/not-eligible$/);
  await expect(page.getByText("We haven't saved anything you entered.")).toBeVisible();
  expect(await requestCount()).toBe(before);
});

test("a full request is stored once and emailed to the team", async ({ page }) => {
  const email = uniqueEmail("full");
  await startForm(page);
  await fillDetails(page, email);
  await page.getByRole("button", { name: "Send request" }).dblclick();
  await expect(page).toHaveURL(/\/apply\/thanks/);
  await expect(page.getByText(/S2S-\d{4}/)).toBeVisible();
  expect(await requestCount(email)).toBe(1);

  const sql = adminSql();
  const emails = await sql<{ to_email: string; subject: string; body_text: string }[]>`
    select e.to_email, e.subject, e.body_text from hub.outbound_emails e
    where e.template = 'open_request.team' and e.idempotency_key like ${`open_request:${(await sql<{ id: string }[]>`select id from hub.open_requests where email = ${email}`)[0]!.id}:%`}`;
  await sql.end();
  expect(emails).toHaveLength(1);
  expect(emails[0]!.subject).toContain("Interview request: Robin Testperson");
  expect(emails[0]!.body_text).toContain("A test answer.");
  expect(emails[0]!.body_text).toContain("Weekday evenings after 6");
});

test("the team notification addresses get the email too", async ({ page }) => {
  const sql = adminSql();
  const team = `team.${Date.now()}@${DOMAIN}`;
  await sql`insert into hub.platform_settings (chapter_id, key, value)
            select id, 'notification_emails', ${sql.json([team] as never)} from hub.chapters
            on conflict (chapter_id, key) do update set value = excluded.value`;
  try {
    const email = uniqueEmail("team");
    await startForm(page);
    await fillDetails(page, email);
    await page.getByRole("button", { name: "Send request" }).click();
    await expect(page).toHaveURL(/\/apply\/thanks/);
    const [{ id }] = await sql<[{ id: string }]>`select id from hub.open_requests where email = ${email}`;
    const to = await sql<{ to_email: string }[]>`
      select to_email from hub.outbound_emails where idempotency_key like ${`open_request:${id}:%`} order by to_email`;
    expect(to.map((r) => r.to_email)).toEqual([`admin@${DOMAIN}`, team].sort());
  } finally {
    await sql`delete from hub.platform_settings where key = 'notification_emails'`;
    await sql.end();
  }
});

test("missing answers are shown next to the question", async ({ page }) => {
  await startForm(page);
  await page.getByRole("button", { name: "Send request" }).click();
  await expect(page.getByText("Check the highlighted fields.")).toBeVisible();
  await expect(page.getByText("Enter your first name.")).toBeVisible();
  await expect(page.getByText("Tell us which days and times work for you.")).toBeVisible();
});

test("13 to 17 needs a parent or guardian email", async ({ page }) => {
  const email = uniqueEmail("teen");
  await startForm(page, "13 to 17");
  await fillDetails(page, email);
  await page.getByRole("button", { name: "Send request" }).click();
  await expect(page.getByText("Enter a parent or guardian's email address.")).toBeVisible();
  expect(await requestCount(email)).toBe(0);
  await page.getByLabel("Parent or guardian's email").fill(`parent.${Date.now()}@${DOMAIN}`);
  await page.getByRole("button", { name: "Send request" }).click();
  await expect(page).toHaveURL(/\/apply\/thanks/);
  expect(await requestCount(email)).toBe(1);
});

test("if the questions changed after the page opened, it asks them to reload and keeps their answers", async ({ page }) => {
  const email = uniqueEmail("stale");
  await startForm(page);
  await fillDetails(page, email);
  // As if the team published a new version of the form while this page was open.
  await page.locator('[name="form_version"]').evaluate((el) => ((el as HTMLInputElement).value = "00000000-0000-4000-8000-000000000000"));
  await page.getByRole("button", { name: "Send request" }).click();
  await expect(page.getByText("The questions changed after you opened this page.", { exact: false })).toBeVisible();
  await expect(page.getByLabel("First name")).toHaveValue("Robin");
  expect(await requestCount(email)).toBe(0);
});

test("the hidden spam trap drops a request without storing it", async ({ page }) => {
  const email = uniqueEmail("bot");
  await startForm(page);
  await fillDetails(page, email);
  await page.locator('[name="website"]').fill("https://spam.example");
  await page.getByRole("button", { name: "Send request" }).click();
  await expect(page).toHaveURL(/\/apply\/thanks/);
  expect(await requestCount(email)).toBe(0);
});
