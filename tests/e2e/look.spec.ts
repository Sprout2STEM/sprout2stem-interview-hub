import { expect, test } from "@playwright/test";
import { ADMIN_PASSWORD, setAdminPassword, signInAdmin } from "./helpers";

// The Hub's look: a greenhouse field journal. A pale mint page with a faint lab-notebook grid,
// Alegreya headings over Alegreya Sans text, white cards, and on the home page a pine-green panel
// where four plants grow, one for each step of the round. That growth is the only motion on the site.

const keyframeAnimations = () => document.getAnimations().filter((a) => !(a instanceof CSSTransition));

test("the Hub looks like a greenhouse field journal", async ({ page }) => {
  await page.goto("/");
  const look = await page.evaluate(() => {
    const html = getComputedStyle(document.documentElement);
    return {
      background: html.backgroundColor,
      grid: html.backgroundImage,
      scheme: html.colorScheme,
      body: getComputedStyle(document.body).fontFamily,
      h1: getComputedStyle(document.querySelector("h1")!).fontFamily,
    };
  });
  expect(look.background).toBe("rgb(238, 244, 239)");
  expect(look.grid).toContain("linear-gradient");
  expect(look.scheme).toBe("light");
  expect(look.body).toMatch(/Alegreya Sans/);
  expect(look.h1).toMatch(/Alegreya/);
  expect(look.h1).not.toMatch(/Alegreya Sans/);
});

test("the home panel grows a plant for each step of the round", async ({ page }) => {
  await page.goto("/");
  const steps = page.getByRole("list", { name: "Recruitment timeline" }).getByRole("listitem");
  await expect(steps).toHaveCount(4);
  for (const [i, title] of ["Request an interview", "Pick your time", "Interview", "Hear back"].entries()) {
    await expect(steps.nth(i)).toContainText(title);
    await expect(steps.nth(i).locator("svg")).toHaveCount(1);
  }
  // The plants grow in once as the page opens, then everything is still.
  const names = await page.evaluate(() => document.getAnimations().filter((a) => !(a instanceof CSSTransition)).map((a) => (a as CSSAnimation).animationName));
  expect(names.length).toBeGreaterThan(0);
  expect([...new Set(names)].sort()).toEqual(["plant-draw", "plant-unfurl", "seed-drift"]);
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
});

test("only the home panel moves, and reduced motion shows the plants fully grown", async ({ page, browser }) => {
  for (const path of ["/apply", "/admin"]) {
    await page.goto(path);
    await expect(page.locator("canvas")).toHaveCount(0);
    expect(await page.evaluate(keyframeAnimations).then((a) => a.length), path).toBe(0);
  }
  const still = await (await browser.newContext({ reducedMotion: "reduce" })).newPage();
  await still.goto("/");
  expect(await still.evaluate(() => document.getAnimations().filter((a) => !(a instanceof CSSTransition)).length)).toBe(0);
  const offsets = await still.locator(".plant-stem").evaluateAll((els) => els.map((el) => getComputedStyle(el).strokeDashoffset));
  expect(offsets.length).toBeGreaterThan(3);
  expect(new Set(offsets)).toEqual(new Set(["0px"]));
  await still.context().close();
});

test("the home page leads with one clear sunflower button", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Help younger students grow into scientists, builders and makers." })).toBeVisible();
  const cta = page.getByRole("main").getByRole("link", { name: "Request an interview" });
  const colors = await cta.evaluate((el) => [getComputedStyle(el).backgroundColor, getComputedStyle(el).color]);
  expect(colors).toEqual(["rgb(244, 197, 66)", "rgb(18, 57, 43)"]);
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
