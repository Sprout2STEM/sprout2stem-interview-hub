import { randomBytes, scryptSync } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page } from "@playwright/test";
import postgres from "postgres";

// Matches scripts/e2e-server.ts: a disposable database with SYNTHETIC data only.
const ADMIN_URL = `postgres://postgres:postgres@127.0.0.1:${process.env.E2E_DB_PORT ?? 54339}/hub`;
export const DOMAIN = "demo.sprout2stem.test";
export const ADMIN_PASSWORD = "a long admin password";

export function adminSql() {
  return postgres(ADMIN_URL, { max: 1, onnotice: () => {} });
}

/**
 * The suite signs in and sends requests far more often than a real person could, all from one
 * machine, which trips the Hub's rate limits. Clear them in this throwaway database; the limits
 * themselves are checked by the database tests.
 */
export async function resetRateLimits(): Promise<void> {
  const sql = adminSql();
  await sql`delete from hub_auth.rate_limits`;
  await sql.end();
}

/** The code shown on screen for invented @demo.sprout2stem.test addresses (they can't receive email). */
export async function shownCode(page: Page): Promise<string> {
  const notice = page.getByText(/so the code is shown here/);
  await expect(notice).toBeVisible();
  const code = (await notice.textContent())?.match(/\d{6}/)?.[0];
  expect(code, "on-screen verification code").toBeTruthy();
  return code!;
}

/** Same format as src/lib/auth/password.ts (scrypt$N$r$p$salt$hash), so tests can start from a known password. */
function scryptHash(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password.normalize("NFKC"), salt, 32, { N: 2 ** 17, r: 8, p: 1, maxmem: 256 * 1024 * 1024 });
  return `scrypt$${2 ** 17}$8$1$${salt.toString("base64url")}$${hash.toString("base64url")}`;
}

/** Sets (or, with null, removes) the /admin password and signs out every admin browser. */
export async function setAdminPassword(password: string | null): Promise<void> {
  const sql = adminSql();
  await sql`delete from hub_auth.admin_sessions`;
  await sql`delete from hub_auth.admin_password`;
  if (password) await sql`insert into hub_auth.admin_password (id, password_hash) values (true, ${scryptHash(password)})`;
  await sql.end();
}

export async function signInAdmin(page: Page, password = ADMIN_PASSWORD): Promise<void> {
  await resetRateLimits();
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Admin sign-in" })).toBeVisible();
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Interview requests" })).toBeVisible();
}

/** One request in the open round, stored the way the form stores it. Returns its id. */
export async function seedRequest(firstName: string): Promise<string> {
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

/** Answers every question shown for the chosen department, by its field name (q_<id>). */
export async function answerQuestions(page: Page, trackId: string) {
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

export async function startForm(page: Page, age: "13 to 17" | "18 or older" = "18 or older") {
  await resetRateLimits();
  await page.goto("/apply");
  await page.getByLabel(age).check();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "Request an interview" })).toBeVisible();
}

export async function fillDetails(page: Page, email: string): Promise<string> {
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

/** WCAG 2.2 A/AA automated checks. Automated checks find only some problems; see docs/KNOWN_LIMITATIONS.md. */
export async function expectNoA11yViolations(page: Page) {
  // If anything on the page is still animating (a transition, say), check the page as people see
  // it once it settles, not half-faded mid-animation.
  await page.evaluate(() =>
    Promise.all(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))),
  );
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  const summary = results.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")}`);
  expect(summary, `accessibility violations on ${page.url()}`).toEqual([]);
}

/** On the booking page: opens a day in the day strip and returns the section with that day's times. */
export async function openDay(page: Page, label: string): Promise<Locator> {
  await page.getByRole("group", { name: "Days" }).getByRole("button", { name: new RegExp(`^${label}`) }).click();
  return page.getByRole("region", { name: label });
}
