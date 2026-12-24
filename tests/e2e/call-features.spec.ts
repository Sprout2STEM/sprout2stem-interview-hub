import { expect, test } from "@playwright/test";
import { applicantIn, MEDIA, newWindow, teamInCall, withMedia } from "./call-helpers";
import { resetRateLimits } from "./helpers";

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
