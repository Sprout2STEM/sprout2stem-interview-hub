import { expect, test, type Browser, type Page } from "@playwright/test";
import { expectNoA11yViolations } from "./helpers";

// The hero's sky follows a place. In tests (SKY_FAKE=1) the weather is made up: South Brunswick
// (where an unknown visitor is placed) has light rain at 6 °C, Tokyo is clear at 9 °C, Oslo has
// snow, Chicago is partly cloudy.
const chip = (page: Page) => page.getByRole("button", { name: /^Weather and time for/ });
const scene = (page: Page) => page.locator(".hero-shot .sky-layer img").last().evaluate((img: HTMLImageElement) => img.currentSrc || img.src);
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
