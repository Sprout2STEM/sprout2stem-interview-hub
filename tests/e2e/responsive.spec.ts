import { expect, test, type Page } from "@playwright/test";
import { DOMAIN, signIn } from "./helpers";

async function expectNoSideways(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `horizontal overflow on ${page.url()}`).toBeLessThanOrEqual(1);
}

test("public and applicant pages fit the screen without sideways scrolling", async ({ page }) => {
  for (const path of ["/", "/start", "/sign-in", "/privacy"]) {
    await page.goto(path);
    await expectNoSideways(page);
  }
  await signIn(page, `casey@${DOMAIN}`);
  for (const path of ["/portal", "/portal/application", "/portal/interview", "/portal/interview/check", "/portal/account"]) {
    await page.goto(path);
    await expectNoSideways(page);
  }
});

test("interviewers can use the staff menu and their interview page on a small screen", async ({ page }) => {
  await signIn(page, `noah@${DOMAIN}`);
  await expect(page).toHaveURL(/\/hub/);
  await expectNoSideways(page);
  const width = page.viewportSize()?.width ?? 0;
  if (width < 1024) {
    await page.getByText("Menu", { exact: true }).click();
    await page.getByRole("link", { name: "My interviews" }).first().click();
  } else {
    await page.getByRole("link", { name: "My interviews" }).first().click();
  }
  await expect(page).toHaveURL(/\/hub\/interviews$/);
  await expectNoSideways(page);
  await page.getByRole("row", { name: /Casey Diaz/ }).getByRole("link").first().click();
  await expect(page.getByRole("heading", { name: "Casey Diaz" })).toBeVisible();
  await expectNoSideways(page);
});
