import { expect, test } from "@playwright/test";
import { ADMIN_PASSWORD, setAdminPassword, signInAdmin } from "./helpers";

// The Hub's look: a night documentary, shot to the house rules of the owner's cinema skill. A
// teal-black scene lit by one warm lamp, haze and dust in the air, dark glass cards, one amber
// accent, light serif titles over bold sans. Dark, never unlit.

const keyframeAnimations = () => document.getAnimations().filter((a) => !(a instanceof CSSTransition)).length;

test("the Hub is a night documentary", async ({ page }) => {
  for (const path of ["/", "/apply", "/admin"]) {
    await page.goto(path);
    const look = await page.evaluate(() => {
      const html = getComputedStyle(document.documentElement);
      const h1 = getComputedStyle(document.querySelector("h1")!);
      return { background: html.backgroundColor, scheme: html.colorScheme, body: getComputedStyle(document.body).fontFamily, h1Font: h1.fontFamily, h1Color: h1.color };
    });
    expect(look, path).toMatchObject({ background: "rgb(7, 16, 18)", scheme: "dark", h1Color: "rgb(233, 239, 235)" });
    expect(look.body, path).toMatch(/Manrope/);
    expect(look.h1Font, path).toMatch(/Cormorant/);
    // The lit backdrop every page sits in: lamp, beams, haze, grain, vignette.
    await expect(page.locator('.scene[aria-hidden="true"]'), path).toHaveCount(1);
  }
});

test("the main button is the one amber accent", async ({ page }) => {
  await page.goto("/");
  const cta = page.getByRole("main").getByRole("link", { name: "Request an interview" }).first();
  const colors = await cta.evaluate((el) => [getComputedStyle(el).backgroundColor, getComputedStyle(el).color]);
  expect(colors).toEqual(["rgb(240, 182, 74)", "rgb(26, 20, 6)"]);
});

test("with reduced motion every page is a still frame", async ({ browser }) => {
  const page = await (await browser.newContext({ reducedMotion: "reduce" })).newPage();
  for (const path of ["/", "/apply", "/admin"]) {
    await page.goto(path);
    await page.waitForTimeout(300);
    expect(await page.evaluate(keyframeAnimations), path).toBe(0);
  }
  await page.context().close();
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
