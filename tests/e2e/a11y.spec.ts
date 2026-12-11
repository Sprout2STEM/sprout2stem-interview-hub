import { expect, test } from "@playwright/test";
import { ADMIN_PASSWORD, expectNoA11yViolations, seedRequest, setAdminPassword, signInAdmin } from "./helpers";

test("public pages pass automated accessibility checks", async ({ page }) => {
  for (const path of ["/", "/apply", "/apply/not-eligible", "/apply/thanks?ref=S2S-0001", "/privacy"]) {
    await page.goto(path);
    await expectNoA11yViolations(page);
  }
  // The request form itself appears after the age question.
  await page.goto("/apply");
  await page.getByLabel("13 to 17").check();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Department").selectOption({ index: 1 });
  await expect(page.getByRole("heading", { name: "Your answers" })).toBeVisible();
  await expectNoA11yViolations(page);
  await page.getByRole("button", { name: "Send request" }).click();
  await expect(page.getByText("Check the highlighted fields.")).toBeVisible();
  await expectNoA11yViolations(page);
});

test("admin pages pass automated accessibility checks", async ({ page }) => {
  await setAdminPassword(null);
  await page.goto("/admin");
  await expectNoA11yViolations(page);
  await setAdminPassword(ADMIN_PASSWORD);
  for (const path of ["/admin", "/admin/forgot"]) {
    await page.goto(path);
    await expectNoA11yViolations(page);
  }
  const id = await seedRequest("Avery");
  await signInAdmin(page);
  for (const path of ["/admin", "/admin?show=all", `/admin/requests/${id}`, "/admin/settings"]) {
    await page.goto(path);
    await expectNoA11yViolations(page);
  }
});
