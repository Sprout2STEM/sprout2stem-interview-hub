import { expect, test, type Browser, type Page } from "@playwright/test";

// The hero's physics (fx/hero-life.tsx). In tests (SKY_FAKE=1) made-up places have a fixed time of
// day and weather: Dawnton (dawn, clear), Noonburg (day, clear), Nightford (night, clear), Stormhaven
// (a thunderstorm); South Brunswick has light rain and Oslo snow. A place is chosen by its cookie,
// as the place picker would, and the canvas reports what it's running in data attributes.
const at = async (browser: Browser, baseURL: string | undefined, place?: { name: string; lat: number; lon: number }, options: Parameters<Browser["newContext"]>[0] = {}) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, timezoneId: "America/New_York", ...options });
  if (place) {
    const value = encodeURIComponent(JSON.stringify({ name: place.name, region: "", country: "", lat: place.lat, lon: place.lon, tz: place.name === "Oslo" ? "Europe/Oslo" : "UTC" }));
    await context.addCookies([{ name: "hub_place", value, url: baseURL! }]);
  }
  const page = await context.newPage();
  await page.goto("/");
  return page;
};
const life = (page: Page) => page.locator("canvas.hero-life");
const num = (page: Page, key: string) => life(page).evaluate((c: HTMLCanvasElement, k) => Number(c.dataset[k] ?? 0), key);
const SLOW = { timeout: 25_000 };

const slowWebkit = (browserName: string) => browserName === "webkit" && process.platform === "win32";

test("rain lands on the clover and splashes", async ({ browser, baseURL, browserName }) => {
  test.skip(slowWebkit(browserName), "WebKit's Windows test build draws about one frame a second, too few for this motion (covered on Chromium; real Safari draws normally)");
  const page = await at(browser, baseURL);
  await expect(life(page)).toHaveClass(/weather-fx/);
  await expect.poll(() => num(page, "map"), SLOW).toBe(1);
  await expect.poll(() => num(page, "hits"), SLOW).toBeGreaterThan(20);
  await page.context().close();
});

test("snow settles on the leaves and ground", async ({ browser, baseURL, browserName }) => {
  test.skip(slowWebkit(browserName), "WebKit's Windows test build draws about one frame a second, too few for this motion (covered on Chromium; real Safari draws normally)");
  const page = await at(browser, baseURL, { name: "Oslo", lat: 59.91, lon: 10.75 });
  await expect.poll(() => num(page, "flakes"), SLOW).toBeGreaterThan(10);
  await expect.poll(() => num(page, "settled"), SLOW).toBeGreaterThan(5);
  await page.context().close();
});

test("fireflies come out on a clear night", async ({ browser, baseURL, browserName }) => {
  test.skip(slowWebkit(browserName), "WebKit's Windows test build draws about one frame a second, too few for this motion (covered on Chromium; real Safari draws normally)");
  const page = await at(browser, baseURL, { name: "Nightford", lat: 14, lon: -36 });
  await expect(life(page)).not.toHaveClass(/weather-fx/);
  await expect.poll(() => num(page, "fireflies"), SLOW).toBeGreaterThanOrEqual(8);
  await page.context().close();
});

test("on a sunny day the open flower puffs pollen and a bee visits, then leaves when it closes", async ({ browser, baseURL, browserName }) => {
  test.skip(slowWebkit(browserName), "WebKit's Windows test build draws about one frame a second, too few for this motion (covered on Chromium; real Safari draws normally)");
  const page = await at(browser, baseURL, { name: "Noonburg", lat: 12, lon: -33 });
  const flower = page.locator("[data-flower]");
  await flower.hover();
  await expect(flower).toHaveAttribute("data-bloom", "4", SLOW);
  await expect.poll(() => num(page, "bee"), SLOW).toBe(1);
  await expect.poll(() => num(page, "pollen"), SLOW).toBeGreaterThan(0);
  await page.mouse.move(60, 450);
  await expect.poll(() => num(page, "bee"), { timeout: 40_000 }).toBe(0);
  await page.context().close();
});

test("dew forms on the leaves at dawn", async ({ browser, baseURL, browserName }) => {
  test.skip(slowWebkit(browserName), "WebKit's Windows test build draws about one frame a second, too few for this motion (covered on Chromium; real Safari draws normally)");
  const page = await at(browser, baseURL, { name: "Dawnton", lat: 10, lon: -30 });
  await expect.poll(() => num(page, "dew"), SLOW).toBeGreaterThan(0);
  await page.context().close();
});

test("a storm flashes and the thunder shakes the picture", async ({ browser, baseURL, browserName }) => {
  test.skip(slowWebkit(browserName), "WebKit's Windows test build draws about one frame a second, too few for this motion (covered on Chromium; real Safari draws normally)");
  const page = await at(browser, baseURL, { name: "Stormhaven", lat: 16, lon: -39 });
  await expect.poll(() => num(page, "shakes"), { timeout: 40_000 }).toBeGreaterThanOrEqual(1);
  await page.context().close();
});

test("a new time of day sends the sun or moon across the sky", async ({ browser, baseURL, browserName }) => {
  test.skip(slowWebkit(browserName), "WebKit's Windows test build draws about one frame a second, too few for this motion (covered on Chromium; real Safari draws normally)");
  const page = await at(browser, baseURL, { name: "Noonburg", lat: 12, lon: -33 });
  await page.getByRole("button", { name: /^Weather and time for/ }).click();
  await page.getByLabel("Search for a place").fill("Nigh");
  await page.getByRole("button", { name: /^Nightford/ }).click();
  await expect.poll(() => num(page, "arc"), SLOW).toBe(1);
  await expect.poll(() => num(page, "fireflies"), SLOW).toBeGreaterThanOrEqual(8);
  await page.context().close();
});

test("the clock's digits roll but it still reads as plain time", async ({ browser, baseURL }) => {
  const page = await at(browser, baseURL);
  await expect(page.locator(".sky-chip .roll").first()).toBeVisible();
  await expect(page.locator("[data-clock]")).toHaveText(/^\d{1,2}:\d{2}:\d{2}\s?[AP]M$/);
  await page.context().close();
});

test("with reduced motion nothing moves: no canvas, and the clock still reads", async ({ browser, baseURL }) => {
  const page = await at(browser, baseURL, { name: "Nightford", lat: 14, lon: -36 }, { reducedMotion: "reduce" });
  await expect(page.locator(".sky-chip")).toContainText("Nightford");
  await expect(life(page)).toHaveCount(0);
  await expect(page.locator("[data-clock]")).toHaveText(/^\d{1,2}:\d{2}:\d{2}\s?[AP]M$/);
  await page.context().close();
});
