import { expect, test, type Browser, type Page } from "@playwright/test";
import { ADMIN_PASSWORD, DOMAIN, adminSql, expectNoA11yViolations, fillDetails, openDay, seedRequest, setAdminPassword, signInAdmin, startForm } from "./helpers";

const NY = "America/New_York";
const dayLabel = (d: Date) => new Intl.DateTimeFormat("en-US", { timeZone: NY, weekday: "long", month: "long", day: "numeric", year: "numeric" }).format(d);
const isoDay = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: NY, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);

/** A day of its own for each browser the suite runs in, since they share one database. */
function testDay(): Date {
  const offset = { desktop: 5, webkit: 9, firefox: 13 }[test.info().project.name] ?? 17;
  return new Date(Date.now() + offset * 24 * 60 * 60 * 1000);
}

async function addTimes(page: Page, day: Date, from: string, to: string) {
  await page.goto("/admin/times");
  await expect(page.getByRole("heading", { name: "Interview times" })).toBeVisible();
  await page.getByLabel("Day", { exact: true }).fill(isoDay(day));
  await page.getByLabel("From").fill(from);
  await page.getByLabel("To").fill(to);
  await page.getByLabel("Each interview").selectOption("30");
  await page.getByRole("button", { name: "Add times" }).click();
  await expect(page.getByText(/^Added \d+ times? on /)).toBeVisible();
}

async function applicantApplies(browser: Browser, email: string): Promise<Page> {
  const applicant = await (await browser.newContext()).newPage();
  await startForm(applicant);
  await fillDetails(applicant, email);
  await applicant.getByRole("button", { name: "Send request" }).click();
  await expect(applicant).toHaveURL(/\/book\/[0-9a-f-]{36}\/[\w-]+\?new=1$/);
  await expect(applicant.getByRole("heading", { name: "Pick a time for your interview, Robin" })).toBeVisible();
  return applicant;
}

async function emailsTo(address: string, template: string): Promise<string[]> {
  const sql = adminSql();
  const rows = await sql<{ subject: string }[]>`select subject from hub.outbound_emails where to_email = ${address} and template = ${template} order by created_at`;
  await sql.end();
  return rows.map((r) => r.subject);
}

test("team adds times, an applicant books one right after applying, changes it, and the team cancels it", async ({ page, browser }) => {
  test.slow(); // a long journey with two browsers; WebKit needs more than the usual minute
  const day = testDay();
  await setAdminPassword(ADMIN_PASSWORD);
  await signInAdmin(page);
  await addTimes(page, day, "16:00", "17:00");
  const section = page.getByRole("region", { name: dayLabel(day) });
  await expect(section.getByText("Free")).toHaveCount(2);

  const email = `booker.${Date.now()}@${DOMAIN}`;
  const applicant = await applicantApplies(browser, email);
  expect(await emailsTo(email, "booking.link")).toHaveLength(1);
  await expectNoA11yViolations(applicant);

  // Book 4:00 PM.
  const mySection = await openDay(applicant, dayLabel(day));
  await mySection.getByRole("button", { name: /^4:00 PM/ }).click();
  const ticket = applicant.getByRole("region", { name: "Your ticket" });
  await expect(ticket).toContainText(dayLabel(day));
  await expect(ticket).toContainText("4:00–4:30 PM");
  await applicant.getByRole("button", { name: "Book this time" }).click();
  await expect(applicant.getByRole("heading", { name: "Your interview is booked" })).toBeVisible();
  await expect(applicant.getByText(`${dayLabel(day)}, 4:00–4:30 PM`)).toBeVisible();
  await expectNoA11yViolations(applicant);
  await expect.poll(() => emailsTo(email, "booking.confirmed")).toHaveLength(1);
  await expect.poll(() => emailsTo(`admin@${DOMAIN}`, "booking.team").then((s) => s.filter((x) => x.includes("Robin Testperson")))).not.toHaveLength(0);

  // The team sees it on the times page and on the request.
  await page.goto("/admin/times");
  await expect(section.getByText("Booked")).toHaveCount(1);
  await section.getByRole("link", { name: "Robin T." }).first().click();
  await expect(page.getByText(`${dayLabel(day)}, 4:00–4:30 PM`)).toBeVisible();
  await expect(page.getByRole("link", { name: "Join call" })).toBeVisible();

  // The call link is there, but it isn't time yet.
  const join = await applicant.getByRole("link", { name: "Join your interview" }).getAttribute("href");
  await applicant.goto(join!);
  await expect(applicant.getByRole("heading", { name: "Your interview starts at 4:00 PM" })).toBeVisible();
  await applicant.goBack();

  // Change to 4:30.
  await applicant.getByRole("button", { name: "Change time" }).click();
  await (await openDay(applicant, dayLabel(day))).getByRole("button", { name: /^4:30 PM/ }).click();
  await applicant.getByRole("button", { name: "Book this time" }).click();
  await expect(applicant.getByText(`${dayLabel(day)}, 4:30–5:00 PM`)).toBeVisible();
  await expect.poll(() => emailsTo(email, "booking.confirmed")).toHaveLength(2);

  // The team cancels it: the applicant is asked to pick again.
  await page.goto("/admin/times");
  await section.getByRole("button", { name: "Cancel booking" }).click();
  await section.getByRole("button", { name: "Yes, cancel it" }).click();
  await expect(section.getByText("Booked")).toHaveCount(0);
  await expect.poll(() => emailsTo(email, "booking.cancelled_by_team")).toHaveLength(1);
  await applicant.reload();
  await expect(applicant.getByRole("heading", { name: "Pick a time for your interview, Robin" })).toBeVisible();
  await applicant.context().close();
});

test("an applicant can cancel their own time, and a wrong booking link is refused", async ({ page, browser }) => {
  const day = new Date(testDay().getTime() + 24 * 60 * 60 * 1000);
  await setAdminPassword(ADMIN_PASSWORD);
  await signInAdmin(page);
  await addTimes(page, day, "10:00", "10:30");
  const applicant = await applicantApplies(browser, `canceller.${Date.now()}@${DOMAIN}`);
  await (await openDay(applicant, dayLabel(day))).getByRole("button", { name: /^10:00 AM/ }).click();
  await applicant.getByRole("button", { name: "Book this time" }).click();
  await expect(applicant.getByRole("heading", { name: "Your interview is booked" })).toBeVisible();
  await applicant.getByRole("button", { name: "Cancel" }).click();
  await applicant.getByRole("button", { name: "Yes, cancel my interview" }).click();
  await expect(applicant.getByRole("heading", { name: "Pick a time for your interview, Robin" })).toBeVisible();

  await applicant.setViewportSize({ width: 375, height: 740 });
  expect(await applicant.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  await applicant.goto("/book/00000000-0000-4000-8000-000000000000/not-the-right-key-at-all-123456");
  await expect(applicant.getByRole("heading", { name: "This booking link doesn't work." })).toBeVisible();
  await applicant.context().close();
});

test("an older request gets a booking link from the team", async ({ page }) => {
  await setAdminPassword(ADMIN_PASSWORD);
  const id = await seedRequest(`Old${Date.now() % 100000}`);
  const sql = adminSql();
  const [{ email }] = await sql<[{ email: string }]>`select email from hub.open_requests where id = ${id}`;
  await sql.end();
  await signInAdmin(page);
  await page.goto(`/admin/requests/${id}`);
  await expect(page.getByText("This request is from before booking")).toBeVisible();
  await page.getByRole("button", { name: "Send booking link" }).click();
  await expect(page.getByText(`Booking link emailed to ${email}.`)).toBeVisible();
  expect(await emailsTo(email, "booking.link")).toHaveLength(1);
  await expectNoA11yViolations(page);
});

test("interview times can start at any minute, not just quarter hours", async ({ page }) => {
  const day = new Date(testDay().getTime() + 2 * 24 * 60 * 60 * 1000);
  await setAdminPassword(ADMIN_PASSWORD);
  await signInAdmin(page);
  await addTimes(page, day, "16:10", "17:10");
  const section = page.getByRole("region", { name: dayLabel(day) });
  await expect(section.getByText("4:10 PM–4:40 PM")).toBeVisible();
  await expect(section.getByText("4:40 PM–5:10 PM")).toBeVisible();
});

test("adding times keeps what you chose and says exactly why any were skipped", async ({ page }) => {
  const day = new Date(testDay().getTime() + 3 * 24 * 60 * 60 * 1000);
  await setAdminPassword(ADMIN_PASSWORD);
  await signInAdmin(page);
  await addTimes(page, day, "13:00", "14:00");
  await expect(page.getByText(`Added 2 times on ${dayLabel(day)}.`)).toBeVisible();
  // The form still shows the day and times you chose.
  await expect(page.getByLabel("Day", { exact: true })).toHaveValue(isoDay(day));
  await expect(page.getByLabel("From")).toHaveValue("13:00");
  await expect(page.getByLabel("To")).toHaveValue("14:00");

  await page.getByRole("button", { name: "Add times" }).click();
  await expect(page.getByText(
    `Those times overlap interview times you've already added: 1:00–1:30 PM and 1:30–2:00 PM on ${dayLabel(day)}. Choose times that don't overlap, or remove the existing ones first.`,
  )).toBeVisible();

  // A block that runs into one existing time: the rest are added, and the message names the one in the way.
  await page.getByLabel("From").fill("13:45");
  await page.getByLabel("To").fill("15:15");
  await page.getByRole("button", { name: "Add times" }).click();
  await expect(page.getByText(`Added 2 times on ${dayLabel(day)}. Skipped 1 that overlaps 1:30–2:00 PM, which you'd already added.`)).toBeVisible();

  const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
  await page.getByLabel("Day", { exact: true }).fill(isoDay(yesterday));
  await page.getByRole("button", { name: "Add times" }).click();
  await expect(page.getByText("Those times have already passed. Choose a later day or time.")).toBeVisible();
});

/** Answers form posts the way the live site does when the page was loaded before an update. */
async function pretendTheSiteWasUpdated(page: Page) {
  await page.route("**/admin/times", (route) => route.request().method() === "POST"
    ? route.fulfill({ status: 404, headers: { "x-nextjs-action-not-found": "1", "content-type": "text/plain" }, body: "Server action not found." })
    : route.fallback());
}

test("a page left open across an update asks you to reload instead of breaking", async ({ page }) => {
  // Far from the days the other tests use (each browser's testDay() + 0 to 3), so its 9:00 time
  // can't land in another browser's day and change what that test counts.
  const day = new Date(testDay().getTime() + 30 * 24 * 60 * 60 * 1000);
  await setAdminPassword(ADMIN_PASSWORD);
  await signInAdmin(page);
  await addTimes(page, day, "09:00", "09:30");
  await page.getByLabel("From").fill("10:05");
  await page.getByLabel("To").fill("11:05");
  await pretendTheSiteWasUpdated(page);

  // The Add times form says so in place and keeps what you typed.
  await page.getByRole("button", { name: "Add times" }).click();
  await expect(page.getByText("This page is out of date because the Hub was updated after you opened it. Reload the page, then try again.")).toBeVisible();
  await expect(page.getByLabel("From")).toHaveValue("10:05");
  await expect(page.getByRole("heading", { name: "Interview times" })).toBeVisible();

  // Other buttons show a full page that says the same, with a way back.
  await page.getByRole("region", { name: dayLabel(day) }).getByRole("button", { name: "Remove 9:00 AM" }).click();
  await expect(page.getByRole("heading", { name: "This page is out of date" })).toBeVisible();
  await expectNoA11yViolations(page);
  await page.unrouteAll();
  await page.getByRole("button", { name: "Reload page" }).click();
  await expect(page.getByRole("heading", { name: "Interview times" })).toBeVisible();
  await expect(page.getByRole("region", { name: dayLabel(day) }).getByText("9:00 AM–9:30 AM")).toBeVisible();
});

test("a time later today shows to applicants, however soon it is", async ({ browser }) => {
  const sql = adminSql();
  const [slot] = await sql<{ starts_at: Date }[]>`
    insert into hub.booking_slots (chapter_id, starts_at, ends_at)
    select id, date_trunc('minute', now()) + interval '41 minutes', date_trunc('minute', now()) + interval '71 minutes' from hub.chapters
    returning starts_at`;
  await sql.end();
  const applicant = await applicantApplies(browser, `soon.${Date.now()}@${DOMAIN}`);
  const time = new Intl.DateTimeFormat("en-US", { timeZone: NY, hour: "numeric", minute: "2-digit" }).format(slot!.starts_at).replace(/ /g, " ");
  await expect((await openDay(applicant, dayLabel(slot!.starts_at))).getByRole("button", { name: new RegExp(`^${time}`) })).toBeVisible();
  await applicant.context().close();
});

test("times are grouped into a day strip, parts of the day and a ticket", async ({ page, browser }) => {
  test.slow();
  const day = new Date(testDay().getTime() + 60 * 24 * 60 * 60 * 1000); // a day no other test uses
  await setAdminPassword(ADMIN_PASSWORD);
  await signInAdmin(page);
  await addTimes(page, day, "11:00", "12:00");
  await addTimes(page, day, "17:00", "18:00");
  const applicant = await applicantApplies(browser, `strip.${Date.now()}@${DOMAIN}`);
  await expect(applicant.getByRole("group", { name: "Days" })).toBeVisible();

  const times = await openDay(applicant, dayLabel(day));
  await expect(times.getByRole("heading", { name: /^Morning/ })).toBeVisible();
  await expect(times.getByRole("heading", { name: /^Evening/ })).toBeVisible();
  await expect(times.getByRole("heading", { name: /^Afternoon/ })).toHaveCount(0);

  await times.getByRole("button", { name: /^5:00 PM/ }).click();
  const ticket = applicant.getByRole("region", { name: "Your ticket" });
  await expect(ticket).toContainText("Admit one · Sprout2STEM interview");
  await expect(ticket).toContainText(dayLabel(day));
  await expect(ticket).toContainText("5:00–5:30 PM");
  await expectNoA11yViolations(applicant);
  await applicant.getByRole("button", { name: "Pick another" }).click();
  await expect(ticket).toHaveCount(0);

  await applicant.getByRole("button", { name: /^Soonest free time/ }).click();
  await expect(applicant.getByRole("region", { name: "Your ticket" })).toBeVisible();

  // With many open days the strip scrolls by itself, never the page (WebKit once counted the
  // scrolled-away cards as page width). Each browser gets its own hour, so they don't overlap.
  const hour = ({ desktop: 13, webkit: 14, firefox: 15 } as Record<string, number>)[test.info().project.name] ?? 16;
  const sql = adminSql();
  for (let d = 200; d < 212; d++) {
    await sql`insert into hub.booking_slots (chapter_id, starts_at, ends_at)
      select id, date_trunc('day', now()) + ${d} * interval '1 day' + ${hour} * interval '1 hour',
                 date_trunc('day', now()) + ${d} * interval '1 day' + ${hour} * interval '1 hour' + interval '30 minutes' from hub.chapters`;
  }
  await sql.end();
  await applicant.setViewportSize({ width: 375, height: 740 });
  await applicant.reload();
  await expect(applicant.getByRole("group", { name: "Days" })).toBeVisible();
  expect(await applicant.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  await applicant.context().close();
});
