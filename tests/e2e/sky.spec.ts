import { expect, test, type Browser, type Page } from "@playwright/test";
import { expectNoA11yViolations } from "./helpers";

// The hero's sky follows a place. In tests (SKY_FAKE=1) the weather is made up: South Brunswick
// (where an unknown visitor is placed) has light rain at 6 °C, Tokyo is clear at 9 °C, Oslo has
// snow, Chicago is partly cloudy.
const chip = (page: Page) => page.getByRole("button", { name: /^Weather and time for/ });
const scene = (page: Page) => page.locator(".hero-shot .sky-photo img").last().evaluate((img: HTMLImageElement) => img.currentSrc || img.src);
const at = async (browser: Browser, options: Parameters<Browser["newContext"]>[0] = {}) =>
  (await browser.newContext({ viewport: { width: 1440, height: 900 }, timezoneId: "America/New_York", ...options })).newPage();

test("the hero shows the sky where you are, with a live clock", async ({ browser }) => {
  const page = await at(browser);
  await page.goto("/");
  await expect(chip(page)).toContainText("South Brunswick");
  await expect(chip(page)).toContainText("Light rain");
  await expect(chip(page)).toContainText("43°F");
  expect(await scene(page)).toMatch(/\/art\/sky-(dawn|day|golden|dusk|night)-overcast-\d+\.(avif|webp)$/);
  await expect(page.locator("canvas.weather-fx")).toHaveCount(1);
  const clock = page.locator("[data-clock]");
  await expect(clock).toHaveText(/^\d{1,2}:\d{2}:\d{2}\s?[AP]M$/);
  const first = await clock.textContent();
  await expect.poll(() => clock.textContent(), { timeout: 4000 }).not.toBe(first);
  await page.context().close();
});

test("with no location to go on, it uses the browser's own time zone", async ({ browser }) => {
  const page = await at(browser, { timezoneId: "America/Chicago" });
  await page.goto("/");
  await expect(chip(page)).toContainText("Chicago");
  await expect(chip(page)).toContainText("Partly cloudy");
  await page.context().close();
});

test("pick any place: the clock, weather and scene follow it, and it's remembered", async ({ browser }) => {
  const page = await at(browser);
  await page.goto("/");
  await chip(page).click();
  await page.getByLabel("Search for a place").fill("Tok");
  await page.getByRole("button", { name: /^Tokyo/ }).click();
  await expect(chip(page)).toContainText("Tokyo");
  await expect(chip(page)).toContainText("Clear");
  await expect(chip(page)).toContainText("9°C");
  expect(await scene(page)).toMatch(/\/art\/sky-(dawn|day|golden|dusk|night)-clear-\d+\.(avif|webp)$/);
  await expect(page.locator("canvas.weather-fx")).toHaveCount(0);
  // The clock is on Tokyo's time, not the browser's.
  const [hour, half] = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tokyo", hour: "numeric" }).format(new Date()).split(/\s/);
  await expect(page.locator("[data-clock]")).toHaveText(new RegExp(String.raw`^${hour}:\d{2}:\d{2}\s?${half}$`));
  expect((await page.context().cookies()).some((c) => c.name === "hub_place")).toBe(true);

  await page.reload();
  await expect(chip(page)).toContainText("Tokyo");
  await chip(page).click();
  await expect(page.getByRole("link", { name: "Weather: Open-Meteo" })).toBeVisible();
  await expectNoA11yViolations(page);
  await page.getByRole("button", { name: "Use my location" }).click();
  await expect(chip(page)).toContainText("South Brunswick");
  expect((await page.context().cookies()).some((c) => c.name === "hub_place")).toBe(false);
  await page.context().close();
});

test("snow shows a snowy scene; with reduced motion nothing falls", async ({ browser }) => {
  for (const reducedMotion of ["no-preference", "reduce"] as const) {
    const page = await at(browser, { reducedMotion });
    await page.goto("/");
    await chip(page).click();
    await page.getByLabel("Search for a place").fill("Osl");
    await page.getByRole("button", { name: /^Oslo/ }).click();
    await expect(chip(page)).toContainText("Snow");
    await expect.poll(() => scene(page)).toMatch(/\/art\/sky-(day|night)-snow-\d+\.(avif|webp)$/);
    await expect(page.locator("canvas.weather-fx")).toHaveCount(reducedMotion === "reduce" ? 0 : 1);
    await page.context().close();
  }
});

test("hover over the clover flower and it blooms, then closes again", async ({ browser }) => {
  const page = await at(browser);
  await page.goto("/");
  const flower = page.locator("[data-flower]");
  await expect(flower).toHaveAttribute("data-bloom", "0");
  // The bud lies over the full render: the top frame is the bud for this sky.
  const bud = page.locator(".hero-shot .bloom-frame img").last();
  await expect.poll(() => bud.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBeGreaterThan(200);
  expect(await bud.evaluate((img: HTMLImageElement) => img.currentSrc)).toMatch(/\/art\/bloom-(dawn|day|golden|dusk|night)-(clear|overcast|snow)-0-\d+\.(avif|webp)$/);
  await flower.hover();
  await expect(flower).toHaveAttribute("data-bloom", "4");
  await expect(page.locator(".hero-shot .bloom-frame:not(.bloom-gone)")).toHaveCount(0);
  await page.mouse.move(60, 400);
  await expect(flower).toHaveAttribute("data-bloom", "0", { timeout: 6000 });
  await expect(page.locator(".hero-shot .bloom-frame.bloom-gone")).toHaveCount(0);
  await page.context().close();
});

test("on a touch screen, a tap opens the flower and another closes it", async ({ browser }) => {
  const page = await at(browser, { viewport: { width: 390, height: 844 }, hasTouch: true });
  await page.goto("/");
  const flower = page.locator("[data-flower]");
  await flower.tap();
  await expect(flower).toHaveAttribute("data-bloom", "4");
  await flower.tap();
  await expect(flower).toHaveAttribute("data-bloom", "0", { timeout: 6000 });
  await page.context().close();
});
