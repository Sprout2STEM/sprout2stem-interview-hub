import { expect, test } from "@playwright/test";

// The Sprout2STEM website's look (sprout2stem.onrender.com), as the member portal also wears it.

test("the Hub wears the Sprout2STEM look", async ({ page }) => {
  await page.goto("/");
  const look = await page.evaluate(() => {
    const html = getComputedStyle(document.documentElement);
    return {
      background: html.backgroundColor,
      scheme: html.colorScheme,
      body: getComputedStyle(document.body).fontFamily,
      h1: getComputedStyle(document.querySelector("h1")!).fontFamily,
    };
  });
  expect(look.background).toBe("rgb(4, 19, 11)");
  expect(look.scheme).toBe("dark");
  expect(look.body).toMatch(/Bricolage/i);
  expect(look.h1).toMatch(/Fraunces/i);
});
