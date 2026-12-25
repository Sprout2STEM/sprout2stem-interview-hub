import { expect, test, type Page } from "@playwright/test";
import { applicantIn, MEDIA, newWindow, teamInCall, withMedia } from "./call-helpers";
import { adminSql, resetRateLimits } from "./helpers";

// The calls' 2026-12-17 upgrades (docs/superpowers/specs/2026-12-17-future-pod-meetings-calls-design.md):
// hands, pins and speaker view, the admin's room controls, the interview panel, settings.
test.describe.configure({ mode: "serial" });
test.use(MEDIA);
test.beforeEach(async ({ context }) => withMedia(context));

test("a raised hand shows for everyone; pinning or speaker view puts one person on the stage", async ({ page, browser }) => {
  test.slow();
  const { link } = await teamInCall(page, "Hana");
  const applicant = await applicantIn(browser, page, link, "Hana");

  await applicant.getByRole("button", { name: "Raise your hand" }).click();
  const tile = page.locator("figure", { has: page.getByText("Hana T.", { exact: true }) });
  await expect(tile.getByText("Hand raised")).toBeAttached();
  await page.getByRole("button", { name: /^People/ }).click();
  await expect(page.getByRole("complementary", { name: "People" })).toContainText("1 hand raised");
  await applicant.keyboard.press("Control+Alt+KeyH"); // the shortcut lowers it again
  await expect(tile.getByText("Hand raised")).toHaveCount(0);
  await page.getByRole("button", { name: "Close panel" }).click();

  const tiles = page.getByTestId("tiles");
  await expect(tiles).toHaveAttribute("data-layout", "grid");
  await tile.hover();
  await page.getByRole("button", { name: "Pin Hana T." }).click();
  await expect(tiles).toHaveAttribute("data-layout", "stage");
  await expect(page.locator("[data-stage-main]")).not.toHaveAttribute("data-stage-main", "self");
  await page.getByRole("button", { name: "Unpin Hana T." }).click();
  await expect(tiles).toHaveAttribute("data-layout", "grid");

  await page.getByRole("button", { name: "More options" }).click();
  await page.getByRole("button", { name: "Speaker view" }).click();
  await expect(tiles).toHaveAttribute("data-layout", "stage");
  await applicant.context().close();
});

test("the team can lock the room, mute everyone, and remove someone", async ({ page, browser }) => {
  test.slow();
  const { link } = await teamInCall(page, "Lior");
  const applicant = await applicantIn(browser, page, link, "Lior");

  // Locked: nobody new can ask to join (here, the applicant on a second device).
  await page.getByRole("button", { name: "More options" }).click();
  await page.getByRole("button", { name: "Lock the room" }).click();
  await expect(page.getByText("Room locked", { exact: true })).toBeVisible();
  const second = await newWindow(browser);
  await resetRateLimits();
  await second.goto(link);
  await second.getByRole("button", { name: "Ask to join" }).click();
  await expect(second.getByText(/locked the room/)).toBeVisible();
  await second.context().close();
  await page.getByRole("button", { name: "More options" }).click();
  await page.getByRole("button", { name: "Unlock the room" }).click();
  await expect(page.getByText("Room locked", { exact: true })).toHaveCount(0);

  // Mute everyone: the applicant's microphone goes off, and they're told why.
  await expect(applicant.getByRole("button", { name: "Turn off microphone" })).toBeVisible();
  await page.getByRole("button", { name: "More options" }).click();
  await page.getByRole("button", { name: "Mute everyone" }).click();
  await expect(applicant.getByRole("button", { name: "Turn on microphone" })).toBeVisible({ timeout: 10_000 });
  await expect(applicant.getByText("The team muted everyone")).toBeVisible();
  await expect(page.getByRole("button", { name: "Turn off microphone" })).toBeVisible(); // not the admin who asked

  // Remove: they're out, and told so.
  await page.getByRole("button", { name: /^People/ }).click();
  await page.getByRole("button", { name: "Remove Lior T." }).click();
  await page.getByRole("button", { name: "Yes, remove Lior T." }).click();
  await expect(applicant.getByRole("heading", { name: "You're no longer in this call." })).toBeVisible({ timeout: 10_000 });
  await applicant.context().close();
});

test("the interview panel: the questions with timers, private notes saved to the request, the scorecard", async ({ page }) => {
  test.slow();
  const { requestId } = await teamInCall(page, "Noor");
  await page.getByRole("button", { name: "Interview" }).click();
  const panel = page.getByRole("complementary", { name: "Interview" });
  const first = panel.locator("[data-question]").first();
  await expect(first).toBeVisible();
  await first.getByRole("button", { name: "Start" }).click();
  await expect(first.locator("[data-timer]")).toContainText("0:01", { timeout: 5_000 });
  await first.getByRole("button", { name: "Pause" }).click();

  await panel.getByRole("button", { name: "Notes" }).click();
  await panel.getByLabel("Your notes on this interview").fill("Explained the robot arm clearly.");
  await expect(panel.getByText("Saved to the request.")).toBeVisible();
  await panel.getByRole("button", { name: "Scorecard" }).click();
  await expect(panel.getByRole("button", { name: "Submit scorecard" })).toBeVisible();
  await expect(panel.getByLabel("Your name")).toHaveValue("Priya");

  await page.goto(`/admin/requests/${requestId}`);
  const notes = page.locator("[data-call-notes]");
  await expect(notes).toContainText("Priya");
  await expect(notes).toContainText("Explained the robot arm clearly.");
});

/** What the database holds for this request's notes (by the one author these tests use). */
async function savedNote(requestId: string): Promise<string | undefined> {
  const sql = adminSql();
  const [row] = await sql<{ body: string }[]>`select body from hub.request_call_notes where request_id = ${requestId}`;
  await sql.end();
  return row?.body;
}
async function openNotes(page: Page) {
  await page.getByRole("button", { name: "Interview" }).click();
  const panel = page.getByRole("complementary", { name: "Interview" });
  await panel.getByRole("button", { name: "Notes" }).click();
  return panel.getByLabel("Your notes on this interview");
}

test("notes keep their last words when you leave the call or close the tab right after typing", async ({ page, context }) => {
  test.slow();
  const { requestId } = await teamInCall(page, "Ines");
  const call = page.url();
  await (await openNotes(page)).fill("Asked great questions.");
  await page.getByRole("button", { name: "Leave call" }).click();
  await expect(page.getByRole("heading", { name: "You left the call." })).toBeVisible();
  await expect.poll(() => savedNote(requestId)).toBe("Asked great questions.");

  // Back in, then the whole tab is closed mid-thought.
  const again = await context.newPage();
  await again.goto(call);
  await again.getByLabel("Your name").fill("Priya");
  await again.getByRole("button", { name: "Join now" }).click();
  const notes = await openNotes(again);
  await expect(notes).toHaveValue("Asked great questions.");
  await notes.fill("Asked great questions. Wants to teach robotics.");
  await again.close({ runBeforeUnload: true });
  await expect.poll(() => savedNote(requestId)).toBe("Asked great questions. Wants to teach robotics.");
});

test("the closing-page note route takes notes only from a signed-in admin on the Hub's own pages", async ({ request, baseURL }) => {
  const data = { request: "00000000-0000-4000-8000-000000000000", author: "Priya", body: "Hello" };
  expect((await request.post("/api/admin/call-notes", { data })).status()).toBe(403);
  expect((await request.post("/api/admin/call-notes", { data, headers: { origin: "https://example.com" } })).status()).toBe(403);
  expect((await request.post("/api/admin/call-notes", { data, headers: { origin: baseURL! } })).status()).toBe(401);
});

test("notes and question timers are still there after opening the chat and coming back", async ({ page }) => {
  test.slow();
  const { requestId } = await teamInCall(page, "Omar");
  const notes = await openNotes(page);
  await notes.fill("Built a line follower.");
  await expect(page.getByText("Saved to the request.")).toBeVisible();
  const panel = page.getByRole("complementary", { name: "Interview" });
  await panel.getByRole("button", { name: "Questions" }).click();
  const first = panel.locator("[data-question]").first();
  await first.getByRole("button", { name: "Start" }).click();
  await expect(first.locator("[data-timer]")).toContainText("0:01", { timeout: 5_000 });
  await first.getByRole("button", { name: "Pause" }).click();

  await page.getByRole("button", { name: /^Chat/ }).click();
  await expect(page.getByRole("complementary", { name: "Chat" })).toBeVisible();
  await expect(panel).toHaveCount(0);
  await page.getByRole("button", { name: "Interview" }).click();
  await expect(first.locator("[data-timer]")).not.toContainText("0:00 /");
  await panel.getByRole("button", { name: "Notes" }).click();
  await expect(notes).toHaveValue("Built a line follower.");
  await notes.pressSequentially(" Calm.");
  await expect.poll(() => savedNote(requestId)).toBe("Built a line follower. Calm.");
});

test("settings: choose the camera and microphone, and noise cleanup", async ({ page }) => {
  await teamInCall(page, "Sol");
  await page.getByRole("button", { name: "More options" }).click();
  await page.getByRole("button", { name: "Settings" }).click();
  const panel = page.getByRole("complementary", { name: "Settings" });
  await expect(panel.getByLabel("Camera")).toBeVisible();
  await expect(panel.getByLabel("Microphone")).toBeVisible();
  const noise = panel.getByRole("checkbox", { name: /Noise cleanup/ });
  await expect(noise).toBeChecked();
  await noise.uncheck();
  await expect(noise).not.toBeChecked();
  await expect(panel.getByRole("checkbox", { name: /Blur my background/ })).toBeVisible();
});
