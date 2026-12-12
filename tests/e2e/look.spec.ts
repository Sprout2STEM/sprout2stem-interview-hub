import { expect, test } from "@playwright/test";
import { ADMIN_PASSWORD, setAdminPassword, signInAdmin } from "./helpers";

// The Hub's look: calm and professional. Light pages and white cards, one typeface (IBM Plex Sans),
// the Sprout2STEM green kept for the main button, links and the current page, and nothing moving.

test("the Hub has a calm, professional look", async ({ page }) => {
  await page.goto("/");
  const look = await page.evaluate(() => {
    const html = getComputedStyle(document.documentElement);
    const h1 = getComputedStyle(document.querySelector("h1")!);
    return { background: html.backgroundColor, scheme: html.colorScheme, body: getComputedStyle(document.body).fontFamily, h1Font: h1.fontFamily, h1Color: h1.color };
  });
  expect(look.background).toBe("rgb(246, 247, 246)");
  expect(look.scheme).toBe("light");
  expect(look.body).toMatch(/IBM Plex Sans/i);
  expect(look.h1Font).toMatch(/IBM Plex Sans/i);
  expect(look.h1Color).toBe("rgb(17, 26, 21)"); // solid ink, not a gradient
});

test("nothing moves: no animated background and no entrances", async ({ page }) => {
  for (const path of ["/", "/apply", "/admin"]) {
    await page.goto(path);
    await expect(page.locator("canvas")).toHaveCount(0);
    // Keyframe animations only: a field's brief border change when it's focused is feedback, not decoration.
    expect(await page.evaluate(() => document.getAnimations().filter((a) => !(a instanceof CSSTransition)).length), path).toBe(0);
  }
});

test("the home page leads with one clear green button", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Help younger students grow into scientists, builders and makers." })).toBeVisible();
  const cta = page.getByRole("main").getByRole("link", { name: "Request an interview" });
  expect(await cta.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe("rgb(21, 128, 61)");
  // The timeline matches how booking works now: applicants pick their own time.
  await expect(page.getByRole("list", { name: "Recruitment timeline" }).getByText("Pick your time")).toBeVisible();
});

test("the top bar shows where you are", async ({ page }) => {
  await page.goto("/");
  const main = page.getByRole("navigation", { name: "Main" });
  await expect(main.getByRole("link", { name: "Request an interview" })).not.toHaveAttribute("aria-current", "page");
  await page.goto("/apply");
  await expect(main.getByRole("link", { name: "Request an interview" })).toHaveAttribute("aria-current", "page");

  await setAdminPassword(ADMIN_PASSWORD);
  await signInAdmin(page);
  await page.goto("/admin/times");
  const admin = page.getByRole("navigation", { name: "Admin" });
  await expect(admin.getByRole("link", { name: "Interview times" })).toHaveAttribute("aria-current", "page");
  await expect(admin.getByRole("link", { name: "Requests" })).not.toHaveAttribute("aria-current", "page");
  await page.goto("/admin");
  await expect(admin.getByRole("link", { name: "Requests" })).toHaveAttribute("aria-current", "page");
});

test("printed pages use dark ink on white paper", async ({ page }) => {
  await page.goto("/privacy");
  await page.emulateMedia({ media: "print" });
  const ink = await page.evaluate(() => ({
    page: getComputedStyle(document.documentElement).backgroundColor,
    heading: getComputedStyle(document.querySelector("h1")!).color,
    text: getComputedStyle(document.querySelector("main p")!).color,
  }));
  expect(ink.page).toBe("rgb(255, 255, 255)");
  expect(ink.heading).toBe("rgb(0, 0, 0)");
  expect(Math.max(...ink.text.match(/\d+/g)!.map(Number))).toBeLessThan(80);
});
