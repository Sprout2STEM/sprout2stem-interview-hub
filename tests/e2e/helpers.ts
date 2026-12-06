import { readFileSync } from "node:fs";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import postgres from "postgres";
import { currentStep, totpAt } from "../../src/lib/auth/totp";

// Matches scripts/e2e-server.ts: a disposable database with SYNTHETIC data only.
const ADMIN_URL = `postgres://postgres:postgres@127.0.0.1:${process.env.E2E_DB_PORT ?? 54339}/hub`;
export const DOMAIN = "demo.sprout2stem.test";

export function adminSql() {
  return postgres(ADMIN_URL, { max: 1, onnotice: () => {} });
}

/** Passwordless sign-in. In this environment the code is shown on screen (manual email provider). */
export async function signIn(page: Page, email: string, startAt = "/sign-in") {
  if (startAt) await page.goto(startAt);
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Send me a code" }).click();
  const notice = page.getByText(/so the code is shown here/);
  await expect(notice).toBeVisible();
  const code = (await notice.textContent())?.match(/\d{6}/)?.[0];
  expect(code, "development sign-in code").toBeTruthy();
  await page.getByLabel("6-digit code").fill(code!);
  await page.getByRole("button", { name: "Sign in" }).click();
  // Wait for the session cookie and redirect before the caller navigates anywhere else.
  await expect(page).not.toHaveURL(/\/sign-in/);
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
  await expect(page).toHaveURL(/\/hub(\/|$|\?)/);
}

/** WCAG 2.2 A/AA automated checks. Automated checks find only some problems; see docs/KNOWN_LIMITATIONS.md. */
export async function expectNoA11yViolations(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  const summary = results.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")}`);
  expect(summary, `accessibility violations on ${page.url()}`).toEqual([]);
}
