import { readFileSync } from "node:fs";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import postgres from "postgres";
import { currentStep, totpAt } from "../../src/lib/auth/totp";
import { DEMO_ACCOUNT_PASSWORD } from "../../src/lib/constants";

export { DEMO_ACCOUNT_PASSWORD };

// Matches scripts/e2e-server.ts: a disposable database with SYNTHETIC data only.
const ADMIN_URL = `postgres://postgres:postgres@127.0.0.1:${process.env.E2E_DB_PORT ?? 54339}/hub`;
export const DOMAIN = "demo.sprout2stem.test";

export function adminSql() {
  return postgres(ADMIN_URL, { max: 1, onnotice: () => {} });
}

/**
 * The suite signs in far more often than a real person could (several browsers × many tests, all from
 * one machine), which trips the Hub's sign-in rate limits. Clear them in this throwaway database;
 * applicant.spec.ts checks separately that the limit works.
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

/** Email + password, then the emailed (here: on-screen) verification code. */
export async function signIn(page: Page, email: string, password = DEMO_ACCOUNT_PASSWORD) {
  await resetRateLimits();
  await page.goto("/sign-in");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Continue" }).click();
  const code = await shownCode(page);
  await page.getByLabel("Verification code").fill(code);
  await page.getByRole("button", { name: "Sign in" }).click();
  // Wait for the session cookie and redirect before the caller navigates anywhere else.
  await expect(page).not.toHaveURL(/\/sign-in/);
}

/** A brand-new applicant: age screen, then account with a password, then the verification code. */
export async function signUp(page: Page, email: string, age: "18 or older" | "13 to 17" = "18 or older", password = "my long e2e password") {
  await resetRateLimits();
  await page.goto("/start");
  await page.getByLabel(age).check();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/sign-up/);
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByLabel("Confirm password").fill(password);
  await page.getByRole("button", { name: "Continue" }).click();
  const code = await shownCode(page);
  await page.getByLabel("Verification code").fill(code);
  await page.getByRole("button", { name: "Create my account" }).click();
  await expect(page).toHaveURL(/\/portal\/welcome/);
}

function totpSecret(email: string): string {
  const text = readFileSync(path.join(".local", "e2e-accounts.txt"), "utf8");
  const line = text.split(/\r?\n/).find((l) => l.startsWith(email));
  const secret = line?.match(/TOTP secret: ([A-Z2-7]+)/)?.[1];
  if (!secret) throw new Error(`No synthetic TOTP secret for ${email}`);
  return secret;
}

/**
 * A code the server will accept: codes can't be replayed within the same 30-second step, so wait
 * for a step newer than the last one this account used.
 */
export async function freshTotp(email: string): Promise<string> {
  const sql = adminSql();
  const [row] = await sql<{ last_used_step: string | null }[]>`
    select f.last_used_step from hub_auth.totp_factors f join hub_auth.users u on u.id = f.user_id where u.email = ${email}`;
  await sql.end();
  const last = row?.last_used_step ? Number(row.last_used_step) : -1;
  while (currentStep() <= last) await new Promise((r) => setTimeout(r, 1000));
  return totpAt(totpSecret(email), currentStep());
}

/** Signs in a leadership account and completes the authenticator step. */
export async function signInStaffWithMfa(page: Page, email: string) {
  await signIn(page, email);
  await expect(page).toHaveURL(/\/hub\/security\/verify/);
  await page.getByLabel("Code").fill(await freshTotp(email));
  await page.getByRole("button", { name: "Continue" }).click();
  // Wait until the code was accepted and the redirect finished (the verify page is itself under /hub).
  await expect(page).not.toHaveURL(/\/hub\/security\/verify/);
  await expect(page).toHaveURL(/\/hub(\/|$|\?)/);
}

/** WCAG 2.2 A/AA automated checks. Automated checks find only some problems; see docs/KNOWN_LIMITATIONS.md. */
export async function expectNoA11yViolations(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  const summary = results.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")}`);
  expect(summary, `accessibility violations on ${page.url()}`).toEqual([]);
}

/**
 * The suite runs once per browser against the same database, so tests that change shared seed
 * data put it back first. Triggers are skipped (as the restore tool does) only for this cleanup.
 */
export async function resetCaseyInterview(): Promise<string> {
  const sql = adminSql();
  try {
    return await sql.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      const [iv] = await tx<{ id: string }[]>`
        select i.id from hub.interviews i join hub.applications a on a.id = i.application_id join hub_auth.users u on u.id = a.applicant_user_id
        where u.email = ${`casey@${DOMAIN}`} and i.status <> 'cancelled' order by i.created_at desc limit 1`;
      if (!iv) throw new Error("Casey's seeded interview is missing");
      await tx`delete from hub.criterion_scores where scorecard_id in (select id from hub.scorecards where interview_id = ${iv.id})`;
      await tx`delete from hub.scorecard_amendments where scorecard_id in (select id from hub.scorecards where interview_id = ${iv.id})`;
      await tx`delete from hub.scorecards where interview_id = ${iv.id}`;
      await tx`delete from hub.interview_notes where interview_id = ${iv.id}`;
      await tx`delete from hub.room_presence where interview_id = ${iv.id}`;
      await tx`delete from hub.admission_overrides where interview_id = ${iv.id}`;
      await tx`delete from hub.attendance_events where interview_id = ${iv.id}`;
      await tx`update hub.interviews set status = 'scheduled', starts_at = now() + interval '5 minutes', ends_at = now() + interval '45 minutes' where id = ${iv.id}`;
      return iv.id;
    }) as string;
  } finally {
    await sql.end();
  }
}

export async function clearAuthenticator(email: string): Promise<void> {
  const sql = adminSql();
  await sql`delete from hub_auth.totp_factors where user_id = (select id from hub_auth.users where email = ${email})`;
  await sql.end();
}
