import { expect, test, type Page } from "@playwright/test";
import { DOMAIN, clearAuthenticator, signIn, signInStaffWithMfa } from "./helpers";

// Record every CSP violation the browser reports, from the first byte of each page.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as { __csp: string[] }).__csp = [];
    document.addEventListener("securitypolicyviolation", (e) => {
      (window as unknown as { __csp: string[] }).__csp.push(`${e.effectiveDirective} blocked ${e.blockedURI || "inline"} (${e.sourceFile}:${e.lineNumber})`);
    });
  });
});

async function expectNoViolations(page: Page) {
  // Violations are reported while the page parses and hydrates; some pages keep a request open,
  // so wait for load plus a short settle instead of network idle.
  await page.waitForLoadState("load");
  await page.waitForTimeout(500);
  const violations = await page.evaluate(() => (window as unknown as { __csp: string[] }).__csp);
  expect(violations, `CSP violations on ${page.url()}`).toEqual([]);
}

test("every page gets a strict policy with a fresh nonce", async ({ page }) => {
  const first = await page.goto("/");
  const second = await page.goto("/sign-in");
  const a = first!.headers()["content-security-policy"] ?? "";
  const b = second!.headers()["content-security-policy"] ?? "";
  expect(a).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9+/=]+' 'strict-dynamic'/);
  expect(a).not.toMatch(/unsafe-inline|unsafe-eval/);
  expect(a).toContain("frame-ancestors 'none'");
  expect(a.match(/'nonce-([^']+)'/)?.[1]).not.toBe(b.match(/'nonce-([^']+)'/)?.[1]);

  // Every script tag the server sends carries this response's nonce. (Chunks that Next.js loads
  // later are inserted by those trusted scripts and allowed by 'strict-dynamic'.)
  const nonce = b.match(/'nonce-([^']+)'/)![1]!;
  const tags = (await second!.text()).match(/<script\b[^>]*>/g) ?? [];
  expect(tags.length).toBeGreaterThan(0);
  expect(tags.filter((t) => !t.includes(`nonce="${nonce}"`))).toEqual([]);
});

test("injected markup can't run script (the usual cross-site scripting route)", async ({ page }) => {
  await page.goto("/sign-in");
  const ran = await page.evaluate(async () => {
    const w = window as unknown as { __pwned?: boolean };
    w.__pwned = false;
    document.body.insertAdjacentHTML("beforeend", '<img src="data:,x" onerror="window.__pwned = true"><a id="js" href="javascript:window.__pwned=true">x</a>');
    (document.getElementById("js") as HTMLAnchorElement).click();
    await new Promise((r) => setTimeout(r, 200));
    return w.__pwned;
  });
  expect(ran).toBe(false);
  // The browser reported the block, which also proves the violation recorder used below works.
  const reported = await page.evaluate(() => (window as unknown as { __csp: string[] }).__csp);
  expect(reported.some((v) => v.startsWith("script-src"))).toBe(true);
});

test("public and applicant pages work with no policy violations", async ({ page }) => {
  for (const path of ["/", "/start", "/sign-in", "/privacy"]) {
    await page.goto(path);
    await expectNoViolations(page);
  }
  await signIn(page, `casey@${DOMAIN}`);
  for (const path of ["/portal", "/portal/application", "/portal/interview", "/portal/interview/check", "/portal/decision", "/portal/account"]) {
    await page.goto(path);
    await expectNoViolations(page);
  }
});

test("staff pages work with no policy violations, including the usage bars", async ({ page }) => {
  await signInStaffWithMfa(page, `priya@${DOMAIN}`);
  for (const path of ["/hub", "/hub/applicants", "/hub/deliberation", "/hub/decisions", "/hub/analytics", "/hub/cycles", "/hub/materials",
    "/hub/organization/members", "/hub/organization/health", "/hub/organization/settings", "/hub/security/setup"]) {
    await page.goto(path);
    await expectNoViolations(page);
  }
});

test("the authenticator QR code renders with no policy violations", async ({ page }) => {
  await clearAuthenticator(`ethan@${DOMAIN}`);
  await signIn(page, `ethan@${DOMAIN}`);
  await page.goto("/hub/security/setup");
  await page.getByRole("button", { name: "Start setup" }).click();
  await expect(page.getByRole("img", { name: "QR code for your authenticator app" }).locator("svg")).toBeVisible();
  await expectNoViolations(page);
});
