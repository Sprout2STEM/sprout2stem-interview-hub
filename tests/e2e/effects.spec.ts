import { expect, test, type Page } from "@playwright/test";
import { ADMIN_PASSWORD, DOMAIN, fillDetails, seedRequest, setAdminPassword, signInAdmin, startForm } from "./helpers";

// The garden effects: each plays once, mostly right after someone does something.
const NY = "America/New_York";
const isoDay = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: NY, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
const dayLabel = (d: Date) => new Intl.DateTimeFormat("en-US", { timeZone: NY, weekday: "long", month: "long", day: "numeric", year: "numeric" }).format(d);
/** Days of their own, away from booking.spec's, for each browser (they share one database). */
const testDay = (plus: number) => new Date(Date.now() + (({ desktop: 40, webkit: 50, firefox: 60 } as Record<string, number>)[test.info().project.name] ?? 70) * 86400000 + plus * 86400000);

async function addTimes(page: Page, day: Date, from: string, to: string) {
  await page.goto("/admin/times");
  await page.getByLabel("Day", { exact: true }).fill(isoDay(day));
  await page.getByLabel("From").fill(from);
  await page.getByLabel("To").fill(to);
  await page.getByLabel("Each interview").selectOption("30");
  await page.getByRole("button", { name: "Add times" }).click();
  await expect(page.getByText(/^Added \d+ times? on /)).toBeVisible();
}

async function score(page: Page, name: string) {
  const card = page.getByRole("region", { name: "Your scorecard" });
  await card.getByLabel("Your name").fill(name);
  const criteria = card.locator("fieldset[data-criterion]");
  for (let i = 0; i < (await criteria.count()); i++) await criteria.nth(i).getByRole("radio", { name: /^3 / }).check();
  await card.getByRole("radio", { name: "Yes", exact: true }).check();
  await card.getByRole("button", { name: "Submit scorecard" }).click();
  await expect(card.getByText(`${name}'s scorecard is submitted.`)).toBeVisible();
}

test("an applicant's own plant shows their stage, and booking makes it bloom and throws petals once", async ({ page, browser }) => {
  test.slow();
  const day = testDay(0);
  await setAdminPassword(ADMIN_PASSWORD);
  await signInAdmin(page);
  await addTimes(page, day, "15:00", "16:00");

  const applicant = await (await browser.newContext()).newPage();
  await startForm(applicant);
  await fillDetails(applicant, `bloom.${Date.now()}@${DOMAIN}`);
  await applicant.getByRole("button", { name: "Send request" }).click();
  const progress = applicant.getByRole("list", { name: "Your progress" });
  await expect(progress.getByRole("listitem")).toHaveCount(4);
  await expect(progress.locator('[aria-current="step"]')).toContainText("Pick your time");
  await expect(applicant.locator(".booking-bloom")).toHaveCount(0);

  await applicant.getByRole("region", { name: dayLabel(day) }).getByRole("button", { name: /^3:00 PM/ }).click();
  await applicant.getByRole("button", { name: "Book this time" }).click();
  await expect(applicant.getByRole("heading", { name: "Your interview is booked" })).toBeVisible();
  await expect(applicant.locator(".booking-bloom")).toBeVisible();
  // Petals fly up, fall, bounce and fade, then their canvas is gone.
  await expect(applicant.locator("canvas.petals")).toHaveCount(1);
  await expect(applicant.locator("canvas.petals")).toHaveCount(0, { timeout: 10_000 });
  await expect(progress.locator('[aria-current="step"]')).toContainText("Interview");

  // Coming back later shows the booking without replaying the bloom.
  await applicant.reload();
  await expect(applicant.getByRole("heading", { name: "Your interview is booked" })).toBeVisible();
  await expect(applicant.locator(".booking-bloom")).toHaveCount(0);
  await applicant.context().close();
});

test("new times sprout in, scorecards fill and leaf, and a sent decision blooms", async ({ page }) => {
  test.slow();
  const day = testDay(1);
  await setAdminPassword(ADMIN_PASSWORD);
  await signInAdmin(page);
  await addTimes(page, day, "11:00", "12:00");
  await expect(page.getByRole("region", { name: dayLabel(day) }).locator("li.sprout-in")).toHaveCount(2);

  const id = await seedRequest(`Leaf${Date.now() % 100000}`);
  await page.goto(`/admin/requests/${id}`);
  const card = page.getByRole("region", { name: "Your scorecard" });
  const tile = card.locator("fieldset[data-criterion]").first().locator("label.level-tile").nth(2);
  await tile.getByRole("radio").check();
  await expect.poll(() => tile.evaluate((el) => getComputedStyle(el).backgroundSize)).toBe("100% 100%");

  await score(page, "Maya");
  await expect(card.locator(".leaf-check")).toBeVisible();
  await score(page, "Jordan");

  const decision = page.getByRole("region", { name: "Decision" });
  await decision.getByRole("radio", { name: "Waitlist" }).check();
  await decision.getByRole("button", { name: "Preview email" }).click();
  await decision.getByRole("button", { name: "Send decision" }).click();
  await expect(decision.getByText("Waitlist", { exact: true })).toBeVisible();
  await expect(decision.locator(".decision-bloom")).toBeVisible();
  await expect(page.locator("canvas.petals")).toHaveCount(1);
  await expect(page.locator("canvas.petals")).toHaveCount(0, { timeout: 10_000 });
});

test("the quiet touches: season, swaying leaves, inked headings and page changes", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("[data-season]")).toHaveAttribute("data-season", /^(winter|spring|summer|autumn)$/);
  const leaf = page.locator(".specimen").first();
  expect(await leaf.evaluate((el) => getComputedStyle(el).transitionProperty)).toContain("transform");

  const heading = page.getByRole("heading", { name: "Departments recruiting this round" });
  await heading.scrollIntoViewIfNeeded();
  await expect(heading.locator(".ink")).toHaveAttribute("data-drawn", "true");

  // Moving between pages still works with the slide (and without it where browsers lack support).
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Request an interview" }).click();
  await expect(page).toHaveURL(/\/apply$/);
  await expect(page.getByRole("heading", { level: 1, name: "Request an interview" })).toBeVisible();
});

test("with reduced motion, underlines are simply drawn", async ({ browser }) => {
  const page = await (await browser.newContext({ reducedMotion: "reduce" })).newPage();
  await page.goto("/");
  const ink = page.locator(".ink").first();
  await expect(ink).toHaveAttribute("data-drawn", "true");
  await expect.poll(() => ink.locator("path").evaluate((el) => getComputedStyle(el).strokeDashoffset)).toBe("0px");
  await page.context().close();
});
