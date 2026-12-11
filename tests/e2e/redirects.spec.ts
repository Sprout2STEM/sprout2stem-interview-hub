import { expect, test } from "@playwright/test";

// Accounts were removed (2026-12-11): old links land on the request form or the admin page.
const OLD_LINKS: [string, RegExp][] = [
  ["/sign-in", /\/apply$/],
  ["/sign-up", /\/apply$/],
  ["/forgot-password", /\/apply$/],
  ["/start", /\/apply$/],
  ["/apply/continue", /\/apply$/],
  ["/portal", /\/apply$/],
  ["/portal/application", /\/apply$/],
  ["/hub", /\/admin$/],
  ["/hub/requests", /\/admin$/],
];

for (const [from, to] of OLD_LINKS) {
  test(`${from} sends people to the right page`, async ({ page }) => {
    await page.goto(from);
    await expect(page).toHaveURL(to);
  });
}

test("the home page leads to the request form and has no sign-in", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Sign in" })).toHaveCount(0);
  await page.getByRole("link", { name: "Request an interview" }).first().click();
  await expect(page).toHaveURL(/\/apply$/);
});
