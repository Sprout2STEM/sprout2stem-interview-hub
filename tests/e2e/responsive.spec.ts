import { expect, test, type Page } from "@playwright/test";
import { ADMIN_PASSWORD, seedRequest, setAdminPassword, signInAdmin } from "./helpers";

async function expectNoSideways(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `horizontal overflow on ${page.url()}`).toBeLessThanOrEqual(1);
}

test("public pages and the request form fit the screen without sideways scrolling", async ({ page }) => {
  for (const path of ["/", "/apply", "/apply/thanks?ref=S2S-0001", "/privacy"]) {
    await page.goto(path);
    await expectNoSideways(page);
  }
  await page.goto("/apply");
  await page.getByLabel("18 or older").check();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Department").selectOption({ index: 1 });
  await expect(page.getByRole("heading", { name: "Your answers" })).toBeVisible();
  await expectNoSideways(page);
});

test("the admin pages work on a small screen", async ({ page }) => {
  await setAdminPassword(ADMIN_PASSWORD);
  const id = await seedRequest("Rowan");
  await signInAdmin(page);
  await expectNoSideways(page);
  await page.goto(`/admin/requests/${id}`);
  await expect(page.getByRole("heading", { name: /Rowan Testperson/ })).toBeVisible();
  await expectNoSideways(page);
  await page.goto("/admin/settings");
  await expectNoSideways(page);
});
