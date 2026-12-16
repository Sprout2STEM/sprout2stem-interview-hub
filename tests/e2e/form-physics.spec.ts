import { expect, test, type Browser, type Page } from "@playwright/test";
import { ADMIN_PASSWORD, DOMAIN, fillDetails, setAdminPassword, signInAdmin, startForm } from "./helpers";

// Part 3 of the physics: the request form, the page after sending and booking
// (docs/superpowers/specs/2026-12-16-form-booking-physics-design.md).
const NY = "America/New_York";
const isoDay = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: NY, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
const slowWebkit = (browserName: string) => browserName === "webkit" && process.platform === "win32";
const SLOW = "WebKit's Windows test build draws about one frame a second, too few for this motion (covered on Chromium; real Safari draws normally)";

test("the form grows a leaf for each answer and flowers when everything is filled in", async ({ page }) => {
  await startForm(page);
  const plant = page.locator(".form-plant");
  await expect(plant).toHaveAttribute("data-grown", "0");
  await page.getByLabel("First name").fill("Robin");
  await expect.poll(async () => Number(await plant.getAttribute("data-grown"))).toBeGreaterThan(0);
  await fillDetails(page, `grower.${Date.now()}@${DOMAIN}`);
  await expect(plant).toHaveAttribute("data-bloom", "true");
  await page.getByLabel("Grade").fill("");
  await expect(plant).toHaveAttribute("data-bloom", "false");
});

test("a field with a problem wobbles; ticking a box drops a seed; the send button squashes", async ({ page, browserName }) => {
  await startForm(page);
  const send = page.getByRole("button", { name: "Send request" });
  expect(await send.evaluate((el) => getComputedStyle(el).transitionProperty)).toContain("scale");
  await page.getByLabel(/I've read the privacy notice/).check();
  await expect(page.locator(".seed-drop")).toHaveCount(1);
  await expect(page.locator(".seed-drop")).toHaveCount(0, { timeout: 5000 });
  await send.click();
  await expect(page.locator('[aria-invalid="true"]').first()).toBeVisible();
  if (!slowWebkit(browserName)) await expect.poll(() => page.locator(".wobble").count()).toBeGreaterThan(0);
});

test("with reduced motion the form still fills in, with no seeds", async ({ browser }) => {
  const page = await (await browser.newContext({ reducedMotion: "reduce" })).newPage();
  await startForm(page);
  await page.getByLabel(/I've read the privacy notice/).check();
  await page.waitForTimeout(200);
  await expect(page.locator(".seed-drop")).toHaveCount(0);
  await page.getByLabel("First name").fill("Robin");
  await expect.poll(async () => Number(await page.locator(".form-plant").getAttribute("data-grown"))).toBeGreaterThan(0);
  await page.context().close();
});

async function addTimes(page: Page, day: Date) {
  await page.goto("/admin/times");
  await page.getByLabel("Day", { exact: true }).fill(isoDay(day));
  await page.getByLabel("From").fill("10:00");
  await page.getByLabel("To").fill("11:00");
  await page.getByLabel("Each interview").selectOption("30");
  await page.getByRole("button", { name: "Add times" }).click();
  await expect(page.getByText(/^Added \d+ times? on /)).toBeVisible();
}

async function applies(browser: Browser): Promise<Page> {
  // A phone-width window with a mouse, so the day strip is wider than the screen and can be dragged.
  const applicant = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await startForm(applicant);
  await fillDetails(applicant, `physics.${Date.now()}@${DOMAIN}`);
  await applicant.getByRole("button", { name: "Send request" }).click();
  await expect(applicant).toHaveURL(/\/book\/[0-9a-f-]{36}\/[\w-]+\?new=1$/);
  return applicant;
}

test("after sending and while booking: reference tiles, swaying plants, a draggable day strip, a time that flies, clover leaves", async ({ page, browser, browserName }) => {
  test.skip(slowWebkit(browserName), SLOW);
  test.slow();
  const base = { desktop: 30, tablet: 40 }[test.info().project.name] ?? 50;
  await setAdminPassword(ADMIN_PASSWORD);
  await signInAdmin(page);
  for (const offset of [0, 1, 2, 3]) await addTimes(page, new Date(Date.now() + (base + offset) * 24 * 60 * 60 * 1000));
  const applicant = await applies(browser);

  // The reference drops in as tiles, and still reads as the reference.
  await expect(applicant.locator(".ref-tile").first()).toBeVisible();
  expect(await applicant.locator(".ref-tiles").first().textContent()).toMatch(/^S2S-\d{4,}$/);

  // The progress plants lean when the page scrolls.
  const progress = applicant.getByRole("list", { name: "Your progress" });
  await applicant.mouse.move(200, 400);
  let leaned = 0;
  for (let i = 0; i < 4; i++) {
    await applicant.mouse.wheel(0, i % 2 ? -500 : 500);
    leaned = Math.max(leaned, Number(await progress.evaluate((el) => el.parentElement?.dataset.sway ?? "0")));
  }
  expect(leaned).toBeGreaterThan(0.2);

  // The day strip drags with the mouse (and a drag isn't a click).
  const strip = applicant.getByRole("group", { name: "Days" });
  await strip.scrollIntoViewIfNeeded();
  const pressedBefore = await strip.locator('[aria-pressed="true"]').textContent();
  const box = (await strip.boundingBox())!;
  const start = await strip.evaluate((el) => el.scrollLeft);
  await applicant.mouse.move(box.x + box.width - 30, box.y + box.height / 2);
  await applicant.mouse.down();
  for (let i = 1; i <= 6; i++) await applicant.mouse.move(box.x + box.width - 30 - i * 35, box.y + box.height / 2);
  await applicant.mouse.up();
  await expect.poll(() => strip.evaluate((el) => el.scrollLeft)).toBeGreaterThan(start + 40);
  expect(await strip.locator('[aria-pressed="true"]').textContent()).toBe(pressedBefore);

  // Picking a time pops it and flies it to the ticket.
  const chip = applicant.locator(".time-chip").first();
  await chip.click();
  await expect(applicant.getByRole("region", { name: "Your ticket" })).toHaveAttribute("data-landed", "true", { timeout: 10_000 });

  // Booking throws petals and tumbling clover leaves.
  await applicant.getByRole("button", { name: "Book this time" }).click();
  await expect(applicant.getByRole("heading", { name: "Your interview is booked" })).toBeVisible();
  await expect(applicant.locator("canvas.petals")).toHaveAttribute("data-clover", "14");
  await applicant.context().close();
});
