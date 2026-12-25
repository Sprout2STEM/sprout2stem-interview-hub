import { expect, test } from "@playwright/test";
import { MEDIA, newWindow, seesVideoFrom, withMedia } from "./call-helpers";
import { ADMIN_PASSWORD, adminSql, expectNoA11yViolations, resetRateLimits, setAdminPassword, signInAdmin } from "./helpers";

// Sprout2STEM meeting links (docs/superpowers/specs/2026-12-17-future-pod-meetings-calls-design.md).
test.describe.configure({ mode: "serial" });
test.use(MEDIA);
test.beforeEach(async ({ context }) => withMedia(context));

test("an admin makes a meeting link; a guest opens it, knocks and is let in; ending it closes the link", async ({ page, browser }) => {
  test.slow();
  await setAdminPassword(ADMIN_PASSWORD);
  await signInAdmin(page);
  await page.goto("/admin/meetings");
  await expect(page.getByRole("heading", { name: "Meetings", level: 1 })).toBeVisible();
  const name = `Robotics weekly ${Date.now() % 10000}`;
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Date (optional)").fill("2027-01-08");
  await page.getByLabel(/^Time \(optional/).fill("17:30");
  await page.getByLabel("Agenda (optional)").fill("Plan the build day");
  await page.getByRole("button", { name: "Make the meeting link" }).click();
  await expect(page.getByText("Meeting made")).toBeVisible();
  const card = page.locator("article", { has: page.getByRole("heading", { name }) });
  const url = (await card.locator("[data-meeting-link]").textContent())!.trim();
  expect(url).toMatch(/\/m\/robotics-weekly-\d+-[a-z2-9]{5}$/);
  await expectNoA11yViolations(page);

  // Its QR code and calendar file.
  await card.getByRole("button", { name: "QR code" }).click();
  await expect.poll(() => card.getByRole("img", { name: `QR code for ${name}` }).evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBeGreaterThan(0);
  const path = new URL(url).pathname;
  const ics = await page.request.get(`${path}/calendar.ics`);
  expect(ics.headers()["content-type"]).toContain("text/calendar");
  const text = await ics.text();
  expect(text).toContain(`SUMMARY:${name}`);
  expect(text).toContain("DESCRIPTION:Plan the build day");

  // The admin joins; a guest opens the link, sees the meeting's details, and knocks.
  await card.getByRole("link", { name: "Join" }).click();
  await expect(page.getByText("Sprout2STEM meeting")).toBeVisible();
  await page.getByLabel("Your name").fill("Priya");
  await page.getByRole("button", { name: "Join now" }).click();
  await expect(page.getByText("Priya (you)")).toBeVisible();

  const guest = await newWindow(browser);
  await resetRateLimits();
  // Everything the call sends this guest, to check that names arrive only once they're let in.
  const replies: { me: { state: string }; people: { name: string }[] }[] = [];
  guest.on("response", async (r) => {
    if (r.request().method() === "GET" && r.url().includes("/api/call/") && r.ok()) replies.push(await r.json().catch(() => ({ me: { state: "" }, people: [] })));
  });
  await guest.goto(path);
  await expect(guest.getByRole("heading", { name: "Ready to join?" })).toBeVisible();
  await expect(guest.getByText(name)).toBeVisible();
  await expect(guest.locator("[data-meeting-details]")).toContainText("Plan the build day");
  await expectNoA11yViolations(guest);
  await guest.getByLabel("Your name").fill("Sam");
  await guest.getByRole("button", { name: "Ask to join" }).click();
  await expect(guest.getByRole("heading", { name: "Asking to be let in…" })).toBeVisible();
  await expect(page.getByText("Sam wants to join")).toBeVisible({ timeout: 10_000 });
  await expect.poll(() => replies.filter((r) => r.me.state === "waiting").length).toBeGreaterThan(0);
  expect(replies.flatMap((r) => r.people)).toEqual([]);
  await page.getByRole("button", { name: "Admit" }).click();
  await seesVideoFrom(page, "Sam");
  await seesVideoFrom(guest, "Priya");
  expect(replies.at(-1)!.people.map((p) => p.name).sort()).toEqual(["Priya", "Sam"]);

  // Call details shows the meeting's link.
  await page.getByRole("button", { name: "Call details" }).click();
  await expect(page.getByRole("complementary", { name: "Call details" })).toContainText(url);
  await page.getByRole("button", { name: "Close panel" }).click();

  // Ended: the guest is told, and the link says so.
  await page.getByRole("button", { name: "More options" }).click();
  await page.getByRole("button", { name: "End call for everyone" }).click();
  await page.getByRole("button", { name: "Yes, end it for everyone" }).click();
  await expect(guest.getByRole("heading", { name: "This call has ended." })).toBeVisible({ timeout: 10_000 });
  await guest.goto(path);
  await expect(guest.getByRole("heading", { name: "This meeting has ended." })).toBeVisible();
  await guest.context().close();
});

test("one network gets 10 tries at a meeting, and using them up doesn't touch other meetings", async ({ page, browser }) => {
  await setAdminPassword(ADMIN_PASSWORD);
  await signInAdmin(page);
  const paths: string[] = [];
  for (const name of [`Busy ${Date.now() % 10000}`, `Quiet ${Date.now() % 10000}`]) {
    await page.goto("/admin/meetings");
    await page.getByLabel("Name").fill(name);
    await page.getByRole("button", { name: "Make the meeting link" }).click();
    const card = page.locator("article", { has: page.getByRole("heading", { name }) });
    paths.push(new URL((await card.locator("[data-meeting-link]").textContent())!.trim()).pathname);
  }
  const guest = await newWindow(browser);
  await resetRateLimits();
  const knock = async (path: string) => {
    await guest.goto(path);
    await guest.getByLabel("Your name").fill("Sam");
    await guest.getByRole("button", { name: "Ask to join" }).click();
  };
  await knock(paths[0]!);
  await expect(guest.getByRole("heading", { name: "Asking to be let in…" })).toBeVisible();
  // As if this network had now asked ten times.
  const sql = adminSql();
  const used = await sql`update hub_auth.rate_limits set count = 10 where bucket like ${`call:meeting-ask:${paths[0]!.slice(3)}:%`}`;
  await sql.end();
  expect(used.count).toBe(1);
  await knock(paths[0]!);
  await expect(guest.getByText(/too many tries from this device/)).toBeVisible();
  await knock(paths[1]!);
  await expect(guest.getByRole("heading", { name: "Asking to be let in…" })).toBeVisible();
  await guest.context().close();
});

test("deleting a meeting makes its link not found; a made-up link is not found", async ({ page }) => {
  await setAdminPassword(ADMIN_PASSWORD);
  await signInAdmin(page);
  await page.goto("/admin/meetings");
  const name = `Board check-in ${Date.now() % 10000}`;
  await page.getByLabel("Name").fill(name);
  await page.getByRole("button", { name: "Make the meeting link" }).click();
  const card = page.locator("article", { has: page.getByRole("heading", { name }) });
  await expect(card).toContainText("Any time");
  const path = new URL((await card.locator("[data-meeting-link]").textContent())!.trim()).pathname;
  await card.getByRole("button", { name: "Delete" }).click();
  await card.getByRole("button", { name: "Yes, delete it" }).click();
  await expect(page.locator("article", { has: page.getByRole("heading", { name }) })).toHaveCount(0);
  expect((await page.request.get(path)).status()).toBe(404);
  expect((await page.request.get("/m/no-such-meeting-zzzzz")).status()).toBe(404);
});

test("a guest's meeting page works without an account, and asks for a name", async ({ browser, page }) => {
  await setAdminPassword(ADMIN_PASSWORD);
  await signInAdmin(page);
  await page.goto("/admin/meetings");
  const name = `Science club ${Date.now() % 10000}`;
  await page.getByLabel("Name").fill(name);
  await page.getByRole("button", { name: "Make the meeting link" }).click();
  const card = page.locator("article", { has: page.getByRole("heading", { name }) });
  const path = new URL((await card.locator("[data-meeting-link]").textContent())!.trim()).pathname;
  const guest = await newWindow(browser);
  await guest.goto(path);
  await guest.getByLabel("Your name").fill("   ");
  await guest.getByRole("button", { name: "Ask to join" }).click();
  await expect(guest.getByText("Enter your name.")).toBeVisible();
  await guest.context().close();
});
