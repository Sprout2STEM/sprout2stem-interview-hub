import { expect, test } from "@playwright/test";
import { ADMIN_PASSWORD, setAdminPassword, signInAdmin } from "./helpers";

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

test("the grid world sits behind ordinary pages but not calls", async ({ page }) => {
  for (const path of ["/", "/admin"]) {
    await page.goto(path);
    await expect(page.locator('canvas.fx-canvas[aria-hidden="true"]')).toHaveCount(1);
    await expect(page.locator(".fx-progress")).toHaveCount(1);
  }
  // A call page (here a link that doesn't work, which still has the call's own look).
  await page.goto("/call/00000000-0000-4000-8000-000000000000/not-the-right-key-at-all-123456");
  await page.waitForLoadState("load");
  await expect(page.locator("canvas.fx-canvas")).toHaveCount(0);
});

test("scrolling fills the bar along the top", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 600 });
  await page.goto("/privacy");
  const scale = () => page.locator(".fx-progress").evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).a);
  expect(await scale()).toBe(0);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect.poll(scale).toBeGreaterThan(0.9);
});

test("reduced motion stops the world", async ({ page }) => {
  await page.goto("/");
  const frame = () => page.locator("canvas.fx-canvas").evaluate((c: HTMLCanvasElement) => c.toDataURL("image/jpeg", 0.5));
  const moving = await frame();
  await page.waitForTimeout(400);
  expect(await frame()).not.toBe(moving);
  // Switched on while the page is open: it settles on one still frame.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForTimeout(150);
  const still = await frame();
  await page.waitForTimeout(400);
  expect(await frame()).toBe(still);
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

test("the home headline settles in word by word", async ({ page }) => {
  await page.goto("/");
  const hero = page.getByRole("heading", { level: 1, name: "Help younger students grow into scientists, builders and makers." });
  await expect(hero).toBeVisible();
  await expect(hero.locator(".hero-word")).toHaveCount(9);
  expect(await hero.locator(".hero-word").first().evaluate((el) => getComputedStyle(el).animationName)).toBe("rise");
  // The timeline matches how booking works now: applicants pick their own time.
  await expect(page.getByRole("list", { name: "Recruitment timeline" }).getByText("Pick your time")).toBeVisible();
});

test("reduced motion shows everything at once", async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: "reduce" });
  const page = await context.newPage();
  await page.goto("/");
  const states = await page.evaluate(() =>
    [...document.querySelectorAll(".hero-word, .rise, .hero-underline, .grow-stem")].map((el) => {
      const s = getComputedStyle(el);
      return `${s.animationName} ${s.opacity}`;
    }),
  );
  expect(states.length).toBeGreaterThan(9);
  expect(new Set(states)).toEqual(new Set(["none 1"]));
  await context.close();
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
