import { expect, test, type Page } from "@playwright/test";
import { ADMIN_PASSWORD, adminSql, expectNoA11yViolations, seedRequest, setAdminPassword, signInAdmin } from "./helpers";

async function emailsTo(address: string, template: string): Promise<string[]> {
  const sql = adminSql();
  const rows = await sql<{ subject: string }[]>`select subject from hub.outbound_emails where to_email = ${address} and template = ${template}`;
  await sql.end();
  return rows.map((r) => r.subject);
}

/** One interviewer fills in and submits the scorecard: the same level for every criterion. */
async function score(page: Page, name: string, level: number, recommendation: string) {
  const card = page.getByRole("region", { name: "Your scorecard" });
  await card.getByLabel("Your name").fill(name);
  const criteria = card.locator("fieldset[data-criterion]");
  const count = await criteria.count();
  expect(count).toBeGreaterThan(0);
  for (let i = 0; i < count; i++) await criteria.nth(i).getByRole("radio", { name: new RegExp(`^${level} `) }).check();
  await card.getByRole("radio", { name: recommendation, exact: true }).check();
  await card.getByLabel("Summary").fill(`${name} thinks they explain ideas clearly.`);
  await card.getByRole("button", { name: "Submit scorecard" }).click();
  await expect(card.getByText(`${name}'s scorecard is submitted.`)).toBeVisible();
}

test("two interviewers score a request and the team sends the decision", async ({ page }) => {
  test.slow();
  await setAdminPassword(ADMIN_PASSWORD);
  const first = `Sage${Date.now() % 100000}`;
  const id = await seedRequest(first);
  const sql = adminSql();
  const [{ email }] = await sql<[{ email: string }]>`select email from hub.open_requests where id = ${id}`;
  await sql.end();
  await signInAdmin(page);
  await page.goto(`/admin/requests/${id}`);

  // The department's interview questions are on the page.
  const questions = page.getByRole("region", { name: "Interview questions" });
  await questions.getByText(/^Show the \d+ questions?$/).click();
  await expect(questions.getByRole("listitem").first()).toBeVisible();

  const decision = page.getByRole("region", { name: "Decision" });
  await expect(decision.getByText("The decision opens once 2 interviewers have submitted scorecards (0 so far).")).toBeVisible();
  await expectNoA11yViolations(page);

  await score(page, "Maya", 3, "Yes");
  await score(page, "Jordan", 4, "Strong yes");

  // Both scorecards side by side, with each criterion's average.
  const compare = page.getByRole("table", { name: "Submitted scorecards" });
  await expect(compare.getByRole("columnheader", { name: "Maya" })).toBeVisible();
  await expect(compare.getByRole("columnheader", { name: "Jordan" })).toBeVisible();
  await expect(compare.getByRole("cell", { name: "3.5" }).first()).toBeVisible();

  // Preview, then send.
  await decision.getByRole("radio", { name: "Accept" }).check();
  await decision.getByLabel("Personal note (optional)").fill("See you Saturday!");
  await decision.getByRole("button", { name: "Preview email" }).click();
  const preview = decision.getByRole("region", { name: "Email preview" });
  await expect(preview.getByText(`Welcome to Sprout2STEM, ${first}!`)).toBeVisible();
  await expect(preview.getByText(/See you Saturday!/)).toBeVisible();
  // The preview folds into a letter and flies off while it sends (physics part 4).
  await preview.evaluate((el) => new MutationObserver(() => { if (el.classList.contains("letter-fly")) (window as unknown as { __flew: boolean }).__flew = true; }).observe(el, { attributes: true }));
  await decision.getByRole("button", { name: "Send decision" }).click();
  expect(await page.evaluate(() => (window as unknown as { __flew?: boolean }).__flew === true)).toBe(true);
  await expect(decision.getByText(`Decision sent to ${email}.`)).toBeVisible();
  await expect(decision.getByText("Accepted", { exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Your scorecard" })).toHaveCount(0);
  await expectNoA11yViolations(page);
  await expect.poll(() => emailsTo(email, "decision.accept")).toEqual([`Welcome to Sprout2STEM, ${first}!`]);

  // The request list shows the scores and the decision.
  await page.goto("/admin?show=all");
  const row = page.getByRole("row", { name: new RegExp(first) });
  await expect(row.getByRole("cell", { name: "2 of 2" })).toBeVisible();
  await expect(row.getByRole("cell", { name: "Accepted" })).toBeVisible();
});
