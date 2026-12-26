import { expect, test, type Browser, type Page } from "@playwright/test";
import { ADMIN_PASSWORD, adminSql, expectNoA11yViolations, resetRateLimits, seedRequest, setAdminPassword, signInAdmin } from "./helpers";

// Two separate browser windows (a team member and an applicant) hold a real video call; the video goes
// straight between them. Edge's fake camera on Windows works in only one window at a time, so each
// window gets its own painted test picture and test tone instead.
test.describe.configure({ mode: "serial" });
const MEDIA = { permissions: ["camera", "microphone"] };
test.use(MEDIA);

const fakeCamera = () => {
  navigator.mediaDevices.getUserMedia = async (want?: MediaStreamConstraints) => {
    const tracks: MediaStreamTrack[] = [];
    if (want?.video) {
      const canvas = Object.assign(document.createElement("canvas"), { width: 320, height: 180 });
      const ctx = canvas.getContext("2d")!;
      let hue = 0;
      setInterval(() => {
        ctx.fillStyle = `hsl(${(hue += 7) % 360} 70% 50%)`;
        ctx.fillRect(0, 0, 320, 180);
      }, 100);
      tracks.push(...canvas.captureStream(10).getVideoTracks());
    }
    if (want?.audio) {
      const audio = new AudioContext();
      const tone = audio.createOscillator();
      const out = audio.createMediaStreamDestination();
      tone.connect(out);
      tone.start();
      tracks.push(...out.stream.getAudioTracks());
    }
    return new MediaStream(tracks);
  };
};
test.beforeEach(async ({ context }) => context.addInitScript(fakeCamera));
async function newWindow(browser: Browser, options: Parameters<Browser["newContext"]>[0] = {}): Promise<Page> {
  const context = await browser.newContext({ ...MEDIA, ...options });
  await context.addInitScript(fakeCamera);
  return context.newPage();
}

async function teamInCall(page: Page, firstName: string): Promise<{ requestId: string; link: string }> {
  await setAdminPassword(ADMIN_PASSWORD);
  const requestId = await seedRequest(firstName);
  await signInAdmin(page);
  await page.goto(`/admin/requests/${requestId}`);
  await page.getByRole("button", { name: "Start interview call" }).click();
  await expect(page).toHaveURL(/\/admin\/calls\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "Ready to join?" })).toBeVisible();
  await page.getByLabel("Your name").fill("Priya");
  await page.getByRole("button", { name: "Join now" }).click();
  await expect(page.getByText("Priya (you)")).toBeVisible();
  await page.getByRole("button", { name: "Call details" }).click();
  const link = await page.getByLabel("The applicant's link").inputValue();
  await page.getByRole("button", { name: "Close panel" }).click();
  return { requestId, link };
}

async function applicantAsks(browser: Browser, link: string, firstName: string): Promise<Page> {
  const applicant = await newWindow(browser);
  await resetRateLimits();
  await applicant.goto(link);
  await expect(applicant.getByRole("heading", { name: "Ready to join?" })).toBeVisible();
  await expect(applicant.getByText(`${firstName} T.`, { exact: true })).toBeVisible();
  await applicant.getByRole("button", { name: "Ask to join" }).click();
  await expect(applicant.getByRole("heading", { name: "Asking to be let in…" })).toBeVisible();
  return applicant;
}

/** True once a tile shows moving video from the other browser. */
async function seesVideoFrom(page: Page, name: string) {
  const tile = page.locator("figure", { has: page.getByText(name, { exact: true }) });
  await expect(tile).toBeVisible({ timeout: 20_000 });
  await expect(tile.getByText("Connecting…")).toHaveCount(0, { timeout: 20_000 });
  await expect.poll(() => tile.locator("video").evaluate((v: HTMLVideoElement) => v.videoWidth), { timeout: 20_000 }).toBeGreaterThan(0);
}

test("team starts a call, the applicant asks to join, the team admits them, and they see each other", async ({ page, browser }) => {
  const { link } = await teamInCall(page, "Robin");
  const applicant = await applicantAsks(browser, link, "Robin");

  await expect(page.getByText("Robin T. wants to join")).toBeVisible();
  await page.getByRole("button", { name: "Admit" }).click();

  await expect(applicant.getByText("Robin T. (you)")).toBeVisible();
  await seesVideoFrom(applicant, "Priya");
  await seesVideoFrom(page, "Robin T.");
  await expectNoA11yViolations(applicant);

  // Turning the camera off shows the initial instead, on the other side too.
  await applicant.getByRole("button", { name: "Turn off camera" }).click();
  await expect(applicant.getByRole("button", { name: "Turn on camera" })).toBeVisible();
  await expect(page.locator("figure", { has: page.getByText("Robin T.", { exact: true }) }).getByText("R", { exact: true })).toBeVisible();

  await applicant.getByRole("button", { name: "Leave call" }).click();
  await expect(applicant.getByRole("heading", { name: "You left the call." })).toBeVisible();
  await expect(page.getByText("Robin T.", { exact: true })).toHaveCount(0, { timeout: 15_000 });
  await applicant.context().close();
});

test("deny tells the applicant they weren't let in", async ({ page, browser }) => {
  const { link } = await teamInCall(page, "Dana");
  const applicant = await applicantAsks(browser, link, "Dana");
  await page.getByRole("button", { name: "Deny" }).click();
  await expect(applicant.getByRole("heading", { name: "The team didn't let you in." })).toBeVisible();
  await applicant.context().close();
});

test("ending the call tells the applicant, and the link stops working", async ({ page, browser }) => {
  const { link } = await teamInCall(page, "Eli");
  const applicant = await applicantAsks(browser, link, "Eli");
  await page.getByRole("button", { name: "More options" }).click();
  await page.getByRole("button", { name: "End call for everyone" }).click();
  await page.getByRole("button", { name: "Yes, end it for everyone" }).click();
  await expect(page.getByRole("heading", { name: "This call has ended." })).toBeVisible();
  await expect(applicant.getByRole("heading", { name: "This call has ended." })).toBeVisible();
  await applicant.goto(link);
  await expect(applicant.getByRole("heading", { name: "This call has ended." })).toBeVisible();
  await applicant.context().close();
});

test("a wrong link is refused", async ({ page }) => {
  await page.goto("/call/00000000-0000-4000-8000-000000000000/not-the-right-key-at-all-123456");
  await expect(page.getByRole("heading", { name: "This link doesn't work." })).toBeVisible();
});

test("the call screens fit a phone and pass accessibility checks", async ({ page, browser }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  const { link } = await teamInCall(page, "Fay");
  await expectNoA11yViolations(page);
  const sideways = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(await sideways()).toBeLessThanOrEqual(1);

  const applicant = await newWindow(browser, { viewport: { width: 375, height: 740 } });
  await resetRateLimits();
  await applicant.goto(link);
  await expect(applicant.getByRole("heading", { name: "Ready to join?" })).toBeVisible();
  await expectNoA11yViolations(applicant);
  await applicant.getByRole("button", { name: "Ask to join" }).click();
  await expect(applicant.getByRole("heading", { name: "Asking to be let in…" })).toBeVisible();
  await expectNoA11yViolations(applicant);
  expect(await applicant.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);

  await page.getByRole("button", { name: "Admit" }).click();
  await expect(applicant.getByText("Fay T. (you)")).toBeVisible();
  await page.getByRole("button", { name: "People" }).click();
  await expect(page.getByRole("complementary", { name: "People" }).getByText("Fay T.")).toBeVisible();
  await expectNoA11yViolations(page);
  await applicant.context().close();
});

test("a team link lets another team member ask to join, and a new link turns the old one off", async ({ page, browser }) => {
  await teamInCall(page, "Taylor");
  await page.getByRole("button", { name: "Call details" }).click();
  await page.getByRole("button", { name: "Create a team link" }).click();
  const teamLink = page.getByLabel("Team link");
  await expect(teamLink).toHaveValue(/\/call\/[0-9a-f-]{36}\/team\/[\w-]{20,}$/);
  const first = await teamLink.inputValue();
  await page.getByRole("button", { name: "Close panel" }).click();

  // Sam, from another department, opens it, gives a name and knocks.
  const sam = await newWindow(browser);
  await resetRateLimits();
  await sam.goto(first);
  await expect(sam.getByRole("heading", { name: "Ready to join?" })).toBeVisible();
  await expectNoA11yViolations(sam);
  await sam.getByLabel("Your name").fill("Sam");
  await sam.getByRole("button", { name: "Ask to join" }).click();
  await expect(sam.getByRole("heading", { name: "Asking to be let in…" })).toBeVisible();

  await expect(page.getByText("Sam (team) wants to join")).toBeVisible();
  await page.getByRole("button", { name: "Admit" }).click();
  await expect(sam.getByText("Sam (you)")).toBeVisible();
  await seesVideoFrom(sam, "Priya");
  await seesVideoFrom(page, "Sam");

  // Sam is in the call only: no links, no letting people in.
  await sam.getByRole("button", { name: "Call details" }).click();
  await expect(sam.getByLabel("Team link")).toHaveCount(0);
  await expect(sam.getByLabel("The applicant's link")).toHaveCount(0);
  await page.getByRole("button", { name: "People" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Sam" })).toContainText("Team");

  // A new link turns the old one off at once.
  await page.getByRole("button", { name: "Call details" }).click();
  await page.getByRole("button", { name: "Make a new link" }).click();
  await expect(page.getByText("The old link will stop working.")).toBeVisible();
  await page.getByRole("button", { name: "Yes, make a new link" }).click();
  await expect(page.getByLabel("Team link")).not.toHaveValue(first);
  await expect(page.getByLabel("Team link")).toHaveValue(/\/team\//);
  const stranger = await newWindow(browser);
  await stranger.goto(first);
  await expect(stranger.getByRole("heading", { name: "This link doesn't work." })).toBeVisible();
  await expect(stranger.getByText("Ask the person who sent it for a new one.")).toBeVisible();

  await stranger.context().close();
  await sam.context().close();
});

test("everyone in the call can chat, and the waiting room can't", async ({ page, browser }) => {
  const { link } = await teamInCall(page, "Casey");
  const applicant = await applicantAsks(browser, link, "Casey");
  await expect(applicant.getByRole("button", { name: /^Chat/ })).toHaveCount(0);

  await page.getByRole("button", { name: /^Chat/ }).click();
  const box = page.getByLabel("Send a message to everyone");
  await box.fill("Welcome! The kit is at https://example.org/kit.");
  await box.press("Enter");
  const priyaLog = page.getByRole("log", { name: "Messages" });
  await expect(priyaLog).toContainText("Welcome!");
  await expect(priyaLog.getByRole("link", { name: "https://example.org/kit" })).toHaveAttribute("target", "_blank");

  await expect(page.getByText("Casey T. wants to join")).toBeVisible();
  await page.getByRole("button", { name: "Admit" }).click();
  await expect(applicant.getByText("Casey T. (you)")).toBeVisible();
  await applicant.getByRole("button", { name: /^Chat/ }).click();
  const theirLog = applicant.getByRole("log", { name: "Messages" });
  await expect(theirLog).not.toContainText("Welcome!"); // sent before they were let in
  await applicant.getByLabel("Send a message to everyone").fill("Thanks, I can hear you.");
  await applicant.getByRole("button", { name: "Send" }).click();
  await expect(theirLog).toContainText("Thanks, I can hear you.");
  await expect(priyaLog).toContainText("Thanks, I can hear you.");
  await expectNoA11yViolations(applicant);

  // While the chat is closed, new messages show as a count.
  await page.getByRole("button", { name: "Close panel" }).click();
  await applicant.getByLabel("Send a message to everyone").fill("One more thing");
  await applicant.getByRole("button", { name: "Send" }).click();
  await expect(page.getByRole("button", { name: "Chat 1" })).toBeVisible();
  await page.getByRole("button", { name: "Chat 1" }).click();
  await expect(priyaLog).toContainText("One more thing");
  await expect(page.getByRole("button", { name: "Chat", exact: true })).toBeVisible();
  await applicant.context().close();
});

test("a waiting person knocks, the tiles spring into place, reactions float for everyone, and new chat messages rise", async ({ page, browser }) => {
  const { link } = await teamInCall(page, "Rae");
  const applicant = await applicantAsks(browser, link, "Rae");
  await expect(page.locator(".call-knock", { hasText: "Rae T. wants to join" })).toHaveClass(/knocking/);
  await page.getByRole("button", { name: "Admit" }).click();
  await expect(applicant.getByText("Rae T. (you)")).toBeVisible();
  // The tiles moved to make room, on a spring.
  await expect.poll(() => page.getByTestId("tiles").evaluate((el) => Number((el as HTMLElement).dataset.moved ?? 0))).toBeGreaterThan(0);

  // A reaction floats up on both screens.
  await page.getByRole("button", { name: "Reactions" }).click();
  await page.getByRole("button", { name: "Clover" }).click();
  await expect(page.locator(".reaction-float", { hasText: "You" })).toHaveCount(1);
  await expect(applicant.locator(".reaction-float", { hasText: "Priya" })).toHaveCount(1, { timeout: 15_000 });

  // A message that arrives while the chat is open rises into place.
  await page.getByRole("button", { name: /^Chat/ }).click();
  await applicant.getByRole("button", { name: /^Chat/ }).click();
  await applicant.getByLabel("Send a message to everyone").fill("Hello there");
  await applicant.getByRole("button", { name: "Send" }).click();
  await expect(page.getByRole("log", { name: "Messages" }).locator("li.chat-rise")).toHaveCount(1, { timeout: 15_000 });
  await applicant.context().close();
});

test("the call screens wear the site's look", async ({ page }) => {
  await setAdminPassword(ADMIN_PASSWORD);
  const requestId = await seedRequest("Lena");
  await signInAdmin(page);
  await page.goto(`/admin/requests/${requestId}`);
  await page.getByRole("button", { name: "Start interview call" }).click();
  const ready = page.getByRole("heading", { name: "Ready to join?" });
  await expect(ready).toBeVisible();
  expect(await ready.evaluate((el) => getComputedStyle(el).fontFamily)).toMatch(/Pixelify/i);
  // Before the call it's dark glass over the living sea; in the call it's solid and the sea is off.
  expect(await page.locator(".call-stage").first().evaluate((el) => getComputedStyle(el).backgroundImage)).toContain("rgba(6, 16, 32, 0.86)");
  expect(await page.getByRole("button", { name: "Join now" }).evaluate((el) => getComputedStyle(el).backgroundColor)).toBe("rgb(126, 224, 138)");

  await page.getByLabel("Your name").fill("Priya");
  await page.getByRole("button", { name: "Join now" }).click();
  await expect(page.getByText("Priya (you)")).toBeVisible();
  await expect(page.getByText("Private · not recorded")).toBeVisible();
  expect(await page.locator(".call-stage").first().evaluate((el) => getComputedStyle(el).backgroundColor)).toBe("rgb(6, 16, 32)");
  await expect(page.locator("html")).not.toHaveAttribute("data-sea", "live"); // the video gets the whole computer
  await expect(page.getByRole("img", { name: "Sprout2STEM" }).or(page.getByText("Sprout2STEM", { exact: true })).first()).toBeVisible();
  await page.getByRole("button", { name: "Call details" }).click();
  await expectNoA11yViolations(page);
});

test("the request page shows the call's links while the call is open", async ({ page }) => {
  const { requestId, link } = await teamInCall(page, "Noor");
  await page.goto(`/admin/requests/${requestId}`);
  const links = page.getByRole("region", { name: "Call links" });
  await expect(links.getByLabel("The applicant's link")).toHaveValue(link);
  await links.getByRole("button", { name: "Create a team link" }).click();
  const teamLink = links.getByLabel("Team link");
  await expect(teamLink).toHaveValue(/\/call\/[0-9a-f-]{36}\/team\/[\w-]{20,}$/);
  const first = await teamLink.inputValue();
  await links.getByRole("button", { name: "Make a new link" }).click();
  await links.getByRole("button", { name: "Yes, make a new link" }).click();
  await expect(teamLink).not.toHaveValue(first);
  await expectNoA11yViolations(page);

  // Once the call has ended there are no links to send.
  const sql = adminSql();
  await sql`update hub.open_calls set status = 'ended', ended_at = now() where request_id = ${requestId}`;
  await sql.end();
  await page.reload();
  await expect(page.getByRole("region", { name: "Interview", exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Call links" })).toHaveCount(0);
});

test("after the interview's time, joining closes everywhere", async ({ page, browser }) => {
  await setAdminPassword(ADMIN_PASSWORD);
  const requestId = await seedRequest("Olu");
  await signInAdmin(page);
  await page.goto(`/admin/requests/${requestId}`);
  await page.getByRole("button", { name: "Start interview call" }).click();
  await expect(page).toHaveURL(/\/admin\/calls\/[0-9a-f-]{36}$/);
  const callPage = page.url();
  await page.goto(`/admin/requests/${requestId}`);
  const link = await page.getByRole("region", { name: "Call links" }).getByLabel("The applicant's link").inputValue();

  // The interview was booked for 20 to 50 minutes ago: joining closed 10 minutes after its end.
  const sql = adminSql();
  await sql`insert into hub.booking_slots (chapter_id, starts_at, ends_at, request_id, booked_at)
            select id, now() - interval '50 minutes', now() - interval '20 minutes', ${requestId}, now() - interval '1 day' from hub.chapters`;
  await sql`update hub.open_calls set starts_at = now() - interval '50 minutes', ends_at = now() - interval '20 minutes' where request_id = ${requestId}`;
  await sql.end();

  await page.reload();
  const interview = page.getByRole("region", { name: "Interview", exact: true });
  await expect(interview.getByText("The interview's time is over")).toBeVisible();
  await expect(interview.getByRole("link", { name: "Join call" })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Call links" })).toHaveCount(0);

  await page.goto(callPage);
  await expect(page.getByRole("heading", { name: "This interview's time is over." })).toBeVisible();

  const applicant = await newWindow(browser);
  await applicant.goto(link);
  await expect(applicant.getByRole("heading", { name: "This interview's time is over." })).toBeVisible();
  await expectNoA11yViolations(applicant);
  await applicant.context().close();
});
