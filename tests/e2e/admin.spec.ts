import { randomBytes, scryptSync } from "node:crypto";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { DOMAIN, adminSql, resetRateLimits, shownCode } from "./helpers";

const PASSWORD = "a long admin password";

/** Same format as src/lib/auth/password.ts (scrypt$N$r$p$salt$hash), so tests can start from a known password. */
function scryptHash(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password.normalize("NFKC"), salt, 32, { N: 2 ** 17, r: 8, p: 1, maxmem: 256 * 1024 * 1024 });
  return `scrypt$${2 ** 17}$8$1$${salt.toString("base64url")}$${hash.toString("base64url")}`;
}

async function setAdminPassword(password: string | null) {
  const sql = adminSql();
  await sql`delete from hub_auth.admin_sessions`;
  await sql`delete from hub_auth.admin_password`;
  if (password) await sql`insert into hub_auth.admin_password (id, password_hash) values (true, ${scryptHash(password)})`;
  await sql.end();
}

async function signInAdmin(page: Page, password = PASSWORD) {
  await resetRateLimits();
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Admin sign-in" })).toBeVisible();
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Interview requests" })).toBeVisible();
}

/** One request in the open round, stored the way the form stores it. */
async function seedRequest(firstName: string): Promise<string> {
  const sql = adminSql();
  const [t] = await sql<{ track: string; cycle: string; form: string; chapter: string }[]>`
    select t.id as track, c.id as cycle, fv.id as form, c.chapter_id as chapter
    from hub.cycles c join hub.form_versions fv on fv.cycle_id = c.id and fv.status = 'published' join hub.tracks t on t.cycle_id = c.id
    where c.status = 'open' order by t.created_at limit 1`;
  const [row] = await sql<{ id: string }[]>`
    insert into hub.open_requests (chapter_id, cycle_id, form_version_id, track_id, reference, first_name, last_name, email, grade,
                                   age_group, available_times, answers)
    values (${t!.chapter}, ${t!.cycle}, ${t!.form}, ${t!.track}, nextval(pg_get_serial_sequence('hub.applications', 'applicant_number')),
            ${firstName}, 'Testperson', ${`${firstName.toLowerCase()}.${Date.now()}@${DOMAIN}`}, '11', '18_plus', 'Saturday mornings',
            ${sql.json([{ label: "Why Sprout2STEM?", answer: "To help younger students." }] as never)})
    returning id`;
  await sql.end();
  return row!.id;
}

async function freshPage(browser: Browser): Promise<Page> {
  return (await browser.newContext()).newPage();
}

test("first visit sets the password with a code sent to the team Gmail", async ({ page }) => {
  await setAdminPassword(null);
  await resetRateLimits();
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Set up the admin password" })).toBeVisible();
  await expect(page.getByText(`admin@${DOMAIN}`)).toBeVisible();
  await page.getByRole("button", { name: "Email me a setup code" }).click();
  await page.getByLabel("Verification code").fill(await shownCode(page));
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("New password", { exact: true }).fill(PASSWORD);
  await page.getByLabel("Confirm new password").fill(PASSWORD);
  await page.getByLabel("Show passwords").check();
  await expect(page.getByLabel("New password", { exact: true })).toHaveAttribute("type", "text");
  await page.getByRole("button", { name: "Save password" }).click();
  await expect(page.getByRole("heading", { name: "Interview requests" })).toBeVisible();
});

test("sign-in: a wrong password says so, the right one opens the list and stays signed in", async ({ page }) => {
  await setAdminPassword(PASSWORD);
  await resetRateLimits();
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Admin sign-in" })).toBeVisible();
  await page.getByLabel("Password", { exact: true }).fill("not the password");
  await page.getByLabel("Show password").check();
  await expect(page.getByLabel("Password", { exact: true })).toHaveAttribute("type", "text");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("That password is wrong.")).toBeVisible();
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Interview requests" })).toBeVisible();
  const cookie = (await page.context().cookies()).find((c) => c.name === "hub_admin");
  expect(cookie?.httpOnly).toBe(true);
  expect(cookie!.expires * 1000 - Date.now()).toBeGreaterThan(29 * 24 * 3600 * 1000);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Interview requests" })).toBeVisible();
});

test("requests: list, open, mark handled, and delete", async ({ page }) => {
  await setAdminPassword(PASSWORD);
  const name = `Quinn${Date.now() % 100000}`;
  await seedRequest(name);
  await signInAdmin(page);
  await page.getByRole("link", { name: new RegExp(name) }).click();
  await expect(page.getByRole("heading", { name: new RegExp(`${name} Testperson`) })).toBeVisible();
  await expect(page.getByText("To help younger students.")).toBeVisible();
  await expect(page.getByText("Saturday mornings")).toBeVisible();

  await page.getByRole("button", { name: "Mark as handled" }).click();
  await expect(page.getByRole("button", { name: "Mark as new" })).toBeVisible();
  await page.goto("/admin");
  await expect(page.getByRole("link", { name: new RegExp(name) })).toHaveCount(0);
  await page.getByRole("link", { name: "All requests" }).click();
  await expect(page.getByRole("link", { name: new RegExp(name) })).toBeVisible();

  await page.getByRole("link", { name: new RegExp(name) }).click();
  await page.getByRole("button", { name: "Delete request" }).click();
  await page.getByRole("button", { name: "Yes, delete it" }).click();
  await expect(page.getByRole("heading", { name: "Interview requests" })).toBeVisible();
  await page.goto("/admin?show=all");
  await expect(page.getByRole("link", { name: new RegExp(name) })).toHaveCount(0);
});

test("forgot password: a code to the team Gmail, a new password, and other browsers are signed out", async ({ page, browser }) => {
  await setAdminPassword(PASSWORD);
  await signInAdmin(page);
  const other = await freshPage(browser);
  await resetRateLimits();
  await other.goto("/admin");
  await other.getByRole("link", { name: "Forgot the password?" }).click();
  await other.getByRole("button", { name: "Email me a code" }).click();
  await other.getByLabel("Verification code").fill(await shownCode(other));
  await other.getByRole("button", { name: "Continue" }).click();
  await other.getByLabel("New password", { exact: true }).fill("a brand new admin password");
  await other.getByLabel("Confirm new password").fill("a brand new admin password");
  await other.getByRole("button", { name: "Save password" }).click();
  await expect(other.getByRole("heading", { name: "Interview requests" })).toBeVisible();

  await page.reload();
  await expect(page.getByRole("heading", { name: "Admin sign-in" })).toBeVisible();
  await signInAdmin(page, "a brand new admin password");
  await other.context().close();
});

test("change password needs the current one", async ({ page }) => {
  await setAdminPassword(PASSWORD);
  await signInAdmin(page);
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByLabel("Current password").fill("wrong current password");
  await page.getByLabel("New password", { exact: true }).fill("another long admin password");
  await page.getByLabel("Confirm new password").fill("another long admin password");
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page.getByText("That password is wrong.")).toBeVisible();
  await page.getByLabel("Current password").fill(PASSWORD);
  await page.getByLabel("New password", { exact: true }).fill("another long admin password");
  await page.getByLabel("Confirm new password").fill("another long admin password");
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page.getByText("Password changed.")).toBeVisible();
  // Changing it keeps this browser signed in.
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Interview requests" })).toBeVisible();
});

test("sign out, and admin pages refuse without a session", async ({ page, browser }) => {
  await setAdminPassword(PASSWORD);
  const id = await seedRequest(`Sam${Date.now() % 100000}`);
  const stranger = await freshPage(browser);
  for (const path of ["/admin/settings", `/admin/requests/${id}`]) {
    await stranger.goto(path);
    await expect(stranger).toHaveURL(/\/admin$/);
    await expect(stranger.getByRole("heading", { name: "Admin sign-in" })).toBeVisible();
  }
  await stranger.context().close();

  await signInAdmin(page);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Admin sign-in" })).toBeVisible();
  await page.goto("/admin/settings");
  await expect(page.getByRole("heading", { name: "Admin sign-in" })).toBeVisible();
});
