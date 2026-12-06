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
