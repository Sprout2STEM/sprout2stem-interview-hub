import { expect, test, type Browser, type Page } from "@playwright/test";

// Part 2 of the physics (the rail, the department cards, site-wide): see
// docs/superpowers/specs/2026-12-16-site-physics-design.md. The season is set with the page clock.
const at = async (browser: Browser, when: string, options: Parameters<Browser["newContext"]>[0] = {}) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, timezoneId: "America/New_York", ...options });
  const page = await context.newPage();
  await page.clock.setFixedTime(new Date(when));
  await page.goto("/");
  return page;
};
const WINTER = "2026-12-16T15:00:00-05:00";
const AUTUMN = "2026-10-15T15:00:00-04:00";
const railX = (page: Page) => page.getByRole("list", { name: "Recruitment timeline" }).evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).m41);
const toRail = async (page: Page) => {
  const section = page.locator("[data-rail]");
  await expect(section).toHaveAttribute("data-mode", "slide");
  const top = await section.evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
  await page.evaluate((y) => window.scrollTo({ top: y, behavior: "instant" }), top);
  return section;
};

const slowWebkit = (browserName: string) => browserName === "webkit" && process.platform === "win32";

test("the rail can be grabbed and thrown: it glides, settles on a chapter, and the cards swing", async ({ browser, browserName }) => {
  test.skip(slowWebkit(browserName), "WebKit's Windows test build draws about one frame a second, too few for this motion (covered on Chromium; real Safari draws normally)");
  const page = await at(browser, WINTER);
  const section = await toRail(page);
  const rail = page.getByRole("list", { name: "Recruitment timeline" });
  await expect.poll(() => railX(page)).toBeGreaterThan(-5);
  const box = (await rail.boundingBox())!;
  const y = box.y + box.height / 2;
  await page.mouse.move(900, y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(900 - i * 45, y);
  const swung = await page.locator(".rail-card").evaluateAll((els) => els.some((el) => Math.abs(parseFloat(getComputedStyle(el).getPropertyValue("--swing"))) > 0.05));
  await page.mouse.up();
  expect(swung).toBe(true);
  await expect.poll(() => railX(page), { timeout: 15_000 }).toBeLessThan(-100);
  // It comes to rest on a chapter, with the cards hanging still.
  await expect.poll(() => section.evaluate((el) => el.querySelectorAll('.rail-card[data-state="lit"]').length)).toBe(1);
  await expect.poll(() => page.locator(".rail-card").evaluateAll((els) => els.every((el) => Math.abs(parseFloat(getComputedStyle(el).getPropertyValue("--swing")) || 0) < 0.1)), { timeout: 20_000 }).toBe(true);
  await page.context().close();
});

test("dragged past the first chapter the rail stretches, and springs back", async ({ browser, browserName }) => {
  test.skip(slowWebkit(browserName), "WebKit's Windows test build draws about one frame a second, too few for this motion (covered on Chromium; real Safari draws normally)");
  const page = await at(browser, WINTER);
  await toRail(page);
  const rail = page.getByRole("list", { name: "Recruitment timeline" });
  const box = (await rail.boundingBox())!;
  const y = box.y + box.height / 2;
  await page.mouse.move(500, y);
  await page.mouse.down();
  for (let i = 1; i <= 6; i++) await page.mouse.move(500 + i * 50, y);
  const stretched = await railX(page);
  expect(stretched).toBeGreaterThan(20);
  expect(stretched).toBeLessThan(140);
  await page.mouse.up();
  await expect.poll(() => railX(page), { timeout: 10_000 }).toBeLessThan(2);
  await page.context().close();
});

test("a vine grows along the rail as you travel it", async ({ browser, browserName }) => {
  test.skip(slowWebkit(browserName), "WebKit's Windows test build draws about one frame a second, too few for this motion (covered on Chromium; real Safari draws normally)");
  const page = await at(browser, WINTER);
  const section = await toRail(page);
  const travel = await section.evaluate((el) => (el as HTMLElement).offsetHeight - window.innerHeight);
  await page.evaluate((d) => window.scrollBy({ top: d, behavior: "instant" }), travel);
  await expect.poll(() => section.evaluate((el) => Number((el as HTMLElement).dataset.vine)), { timeout: 15_000 }).toBeGreaterThan(0.95);
  await expect.poll(() => page.locator(".rail-leaf").last().evaluate((el) => Number(getComputedStyle(el).scale))).toBeGreaterThan(0.9);
  await page.context().close();
});

test("department cards swing when brushed, nudge their neighbours, and their leaves flutter", async ({ browser, browserName }) => {
  test.skip(slowWebkit(browserName), "WebKit's Windows test build draws about one frame a second, too few for this motion (covered on Chromium; real Safari draws normally)");
  const page = await at(browser, WINTER);
  const cards = page.locator(".packets > li");
  test.skip((await cards.count()) < 2, "needs two departments");
  await cards.first().scrollIntoViewIfNeeded();
  const a = (await cards.nth(0).boundingBox())!;
  await page.mouse.move(a.x - 40, a.y + a.height / 2);
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2, { steps: 4 });
  await expect.poll(() => cards.nth(0).evaluate((el) => Math.abs(parseFloat(getComputedStyle(el).rotate) || 0))).toBeGreaterThan(0.05);
  await expect.poll(() => cards.nth(1).evaluate((el) => getComputedStyle(el).translate)).not.toBe("none");
  // A fast sweep past the leaf icons.
  const leaf = (await cards.nth(0).locator(".specimen").boundingBox())!;
  await page.mouse.move(leaf.x - 120, leaf.y + 10);
  await page.mouse.move(leaf.x + 140, leaf.y + 10, { steps: 2 });
  await expect.poll(() => cards.nth(0).locator(".specimen").evaluate((el) => Math.abs(parseFloat(getComputedStyle(el).rotate) || 0))).toBeGreaterThan(0.5);
  await page.context().close();
});

test("in winter snow builds up on the cards and a hover shakes it off", async ({ browser, browserName }) => {
  test.skip(slowWebkit(browserName), "WebKit's Windows test build draws about one frame a second, too few for this motion (covered on Chromium; real Safari draws normally)");
  const page = await at(browser, WINTER);
  const front = page.locator("canvas.site-front");
  const card = page.locator(".packets .card").first();
  await card.scrollIntoViewIfNeeded();
  await page.mouse.move(5, 5);
  await expect.poll(() => front.evaluate((c: HTMLCanvasElement) => Number(c.dataset.caps)), { timeout: 20_000 }).toBeGreaterThan(0);
  await expect.poll(() => front.evaluate((c: HTMLCanvasElement) => Number(c.dataset.snow)), { timeout: 30_000 }).toBeGreaterThan(400);
  await card.hover();
  await expect.poll(() => front.evaluate((c: HTMLCanvasElement) => Number(c.dataset.flurry))).toBeGreaterThan(5);
  await page.context().close();
});

test("in autumn scrolling sends leaves down, and they pile up at the bottom of the page", async ({ browser, browserName }) => {
  test.skip(slowWebkit(browserName), "WebKit's Windows test build draws about one frame a second, too few for this motion (covered on Chromium; real Safari draws normally)");
  const page = await at(browser, AUTUMN);
  const back = page.locator("canvas.site-back");
  await expect(back).toHaveAttribute("data-fall-season", "autumn");
  await page.mouse.move(700, 400);
  for (let i = 0; i < 12; i++) await page.mouse.wheel(0, 400);
  await expect.poll(() => back.evaluate((c: HTMLCanvasElement) => Number(c.dataset.falling) + Number(c.dataset.pile))).toBeGreaterThan(0);
  await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
  await expect.poll(() => back.evaluate((c: HTMLCanvasElement) => Number(c.dataset.pile)), { timeout: 30_000 }).toBeGreaterThan(0);
  await page.context().close();
});

test("the logo's sprout leans into fast scrolling and stands back up", async ({ browser, browserName }) => {
  test.skip(slowWebkit(browserName), "WebKit's Windows test build draws about one frame a second, too few for this motion (covered on Chromium; real Safari draws normally)");
  const page = await at(browser, WINTER);
  const front = page.locator("canvas.site-front");
  await page.mouse.move(700, 400);
  let leaned = 0;
  for (let i = 0; i < 6; i++) {
    await page.mouse.wheel(0, 900);
    leaned = Math.max(leaned, Math.abs(await front.evaluate((c: HTMLCanvasElement) => Number(c.dataset.lean))));
  }
  expect(leaned).toBeGreaterThan(0.5);
  await expect.poll(() => front.evaluate((c: HTMLCanvasElement) => Math.abs(Number(c.dataset.lean))), { timeout: 10_000 }).toBeLessThan(0.1);
  await page.context().close();
});

test("tilting a phone moves the hero's layers", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "the phone's orientation is set through Chromium's own testing controls");
  const page = await at(browser, WINTER, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, permissions: ["accelerometer", "gyroscope", "magnetometer"] });
  await expect(page.locator("[data-clock]")).toHaveText(/\d/); // the page is running
  // Where the browser asks first (iPhone, some Chromium versions) the hero offers a "Tilt" button.
  const offer = page.getByRole("button", { name: "Move the picture by tilting your phone" });
  if (await offer.isVisible()) await offer.tap();
  await expect(page.locator("html")).toHaveAttribute("data-tilt", "on");
  await expect(offer).toBeHidden();
  // Tip the phone 20° to the right.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("DeviceOrientation.setDeviceOrientationOverride", { alpha: 0, beta: 40, gamma: 20 });
  await expect(page.locator("html")).toHaveAttribute("data-tilt-x", "0.67");
  await expect.poll(() => page.locator(".shot-camera").evaluate((el) => Number((el as HTMLElement).style.getPropertyValue("--px")))).toBeGreaterThan(0.3);
  await page.context().close();
});

test("with reduced motion: caps stay still, nothing falls, and nothing swings", async ({ browser }) => {
  const page = await at(browser, AUTUMN, { reducedMotion: "reduce" });
  for (let i = 0; i < 8; i++) await page.mouse.wheel(0, 500);
  await page.waitForTimeout(500);
  expect(await page.locator("canvas.site-back").evaluate((c: HTMLCanvasElement) => Number(c.dataset.falling ?? 0))).toBe(0);
  const cards = page.locator(".packets > li");
  if (await cards.count()) {
    await cards.first().hover();
    await page.waitForTimeout(300);
    expect(await cards.first().evaluate((el) => getComputedStyle(el).rotate)).toBe("none");
  }
  await page.context().close();
});

test("admin and call screens stay calm: no seasonal canvases", async ({ page }) => {
  await page.goto("/admin");
  await expect(page.locator("canvas.site-back")).toHaveCount(0);
  await expect(page.locator("canvas.site-front")).toHaveCount(0);
});
