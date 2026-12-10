import { expect, test } from "@playwright/test";
import { DOMAIN, adminSql, resetCaseyInterview, signIn, signInStaffWithMfa } from "./helpers";

test("the applicant is admitted only when two assigned interviewers are present", async ({ browser }) => {
  test.slow(); // three browsers signing in and polling the room
  // Put Casey's synthetic interview back to its seeded state and into the room window.
  const interview = { id: await resetCaseyInterview() };
  const hubPage = `/hub/interviews/${interview!.id}`;

  const [noahCtx, mayaCtx, caseyCtx] = await Promise.all([browser.newContext(), browser.newContext(), browser.newContext()]);
  const [noah, maya, casey] = await Promise.all([noahCtx.newPage(), mayaCtx.newPage(), caseyCtx.newPage()]);

  await signIn(noah, `noah@${DOMAIN}`);
  await noah.goto(hubPage);
  await noah.getByRole("button", { name: "Join the room" }).click();
  await expect(noah.getByText("Interviewers present: 1 of 2 required")).toBeVisible();

  await signIn(casey, `casey@${DOMAIN}`);
  await casey.goto(`/portal/interview/room/${interview!.id}`);
  await expect(casey.getByText("1 of 2 interviewers have joined.", { exact: false })).toBeVisible();
  await expect(casey.getByRole("link", { name: "Open Google Meet" })).toHaveCount(0);
  expect(await casey.content()).not.toContain("meet.google.com");

  // One interviewer can't admit.
  const admit = noah.getByRole("button", { name: "Admit applicant" });
  await expect(admit).toBeVisible();
  await expect(admit).toBeDisabled();
  await expect(noah.getByText("Waiting for a second interviewer")).toBeVisible();

  await signIn(maya, `maya@${DOMAIN}`);
  await maya.goto(hubPage);
  await maya.getByRole("button", { name: "Join the room" }).click();
  await expect(noah.getByText("Interviewers present: 2 of 2 required")).toBeVisible();

  await expect(admit).toBeEnabled();
  await admit.click();
  await expect(noah.getByText("Applicant admitted.", { exact: false })).toBeVisible();
  await expect(casey.getByRole("link", { name: "Open Google Meet" })).toBeVisible();

  await Promise.all([noahCtx.close(), mayaCtx.close(), caseyCtx.close()]);
});

test("an interviewer can't see a panelist's scorecard before submitting their own", async ({ browser }) => {
  const interview = { id: await resetCaseyInterview() };
  const ctx = await browser.newContext();
  const noah = await ctx.newPage();
  await signIn(noah, `noah@${DOMAIN}`);
  await noah.goto(`/hub/interviews/${interview!.id}`);
  await noah.getByRole("button", { name: "Start scorecard" }).click();
  const groups = noah.getByRole("radiogroup");
  await expect(groups.first()).toBeVisible();
  const count = await groups.count();
  for (let i = 0; i < count; i++) {
    await groups.nth(i).getByRole("radio").nth(2).check();
    await noah.getByLabel("Evidence").nth(i).fill(`Synthetic evidence ${i + 1}: a specific example of their own role.`);
  }
  await noah.locator("label", { hasText: /^Yes$/ }).click();
  await noah.getByRole("button", { name: "Submit scorecard" }).click();
  await expect(noah.getByText(/^Submitted ·/).first()).toBeVisible();
  await ctx.close();

  const mayaCtx = await browser.newContext();
  const maya = await mayaCtx.newPage();
  await signIn(maya, `maya@${DOMAIN}`);
  await maya.goto(`/hub/interviews/${interview!.id}`);
  await expect(maya.getByRole("button", { name: "Start scorecard" })).toBeVisible();
  expect(await maya.content()).not.toContain("Synthetic evidence 1");
  await mayaCtx.close();
});

test("the panel and the admitted applicant see each other in the Hub's own video call", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "Uses Chromium's fake camera and microphone");
  test.slow(); // three browsers with live video
  const interview = { id: await resetCaseyInterview() };
  const hubPage = `/hub/interviews/${interview.id}`;
  const media = { permissions: ["camera", "microphone"] };
  const [noahCtx, mayaCtx, caseyCtx] = await Promise.all([browser.newContext(media), browser.newContext(media), browser.newContext(media)]);
  const [noah, maya, casey] = await Promise.all([noahCtx.newPage(), mayaCtx.newPage(), caseyCtx.newPage()]);
  const connected = (page: typeof noah) => page.locator('[data-call-tile="remote"][data-state="connected"]');

  // The two interviewers join the room and start the call: they see each other before admitting anyone.
  for (const [page, email] of [[noah, `noah@${DOMAIN}`], [maya, `maya@${DOMAIN}`]] as const) {
    await signIn(page, email);
    await page.goto(hubPage);
    await page.getByRole("button", { name: "Join the room" }).click();
    await page.getByRole("button", { name: "Start the video call" }).click();
  }
  await expect(connected(noah)).toHaveCount(1, { timeout: 20_000 });
  await expect(connected(maya)).toHaveCount(1, { timeout: 20_000 });

  // The applicant waits outside: the call refuses them until they're admitted.
  await signIn(casey, `casey@${DOMAIN}`);
  await casey.goto(`/portal/interview/room/${interview.id}`);
  await expect(casey.getByText("Your interviewers are here", { exact: false })).toBeVisible();
  expect((await casey.request.get(`/api/call/${interview.id}?after=0`)).status()).toBe(403);
  await expect(casey.getByRole("button", { name: "Join the video call" })).toHaveCount(0);

  await noah.getByRole("button", { name: "Admit applicant" }).click();
  await casey.getByRole("button", { name: "Join the video call" }).click();
  await expect(connected(casey)).toHaveCount(2, { timeout: 20_000 });
  await expect(connected(noah)).toHaveCount(2, { timeout: 20_000 });
  await expect(casey.getByText(/In the call: .*Noah/)).toBeVisible();

  // Leaving takes you out of everyone else's call.
  await casey.getByRole("button", { name: "Leave the video call" }).click();
  await expect(noah.locator('[data-call-tile="remote"]')).toHaveCount(1, { timeout: 15_000 });

  await Promise.all([noahCtx.close(), mayaCtx.close(), caseyCtx.close()]);
});

test("an admin starts a meeting now, the applicant agrees to recording, and the recording downloads", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "Uses Chromium's fake camera and microphone");
  test.slow();
  const sql = adminSql();
  await sql`update hub.cycles set min_interviewers = 1 where status = 'open'`;
  const media = { permissions: ["camera", "microphone"], acceptDownloads: true };
  const [hostCtx, appCtx] = await Promise.all([browser.newContext(media), browser.newContext(media)]);
  const [host, avery] = await Promise.all([hostCtx.newPage(), appCtx.newPage()]);
  try {
    // The President starts a meeting with Avery from the Meetings tab: no slot, no booking.
    await signInStaffWithMfa(host, `priya@${DOMAIN}`);
    await host.goto("/hub/meetings");
    await host.getByLabel("Applicant").selectOption({ label: (await host.getByLabel("Applicant").locator("option", { hasText: "Avery Chen" }).first().textContent())!.trim() });
    await host.getByRole("button", { name: "Start meeting" }).click();
    await expect(host).toHaveURL(/\/hub\/interviews\/[0-9a-f-]{36}\?started=1/);
    const interviewId = host.url().match(/interviews\/([0-9a-f-]{36})/)![1]!;
    const emailed = await sql`select 1 from hub.outbound_emails where idempotency_key = ${`meeting-started:${interviewId}`}`;
    expect(emailed).toHaveLength(1);
    // The application is right there, beside the call.
    await expect(host.getByLabel("Application answers").getByText("General questions")).toBeVisible();
    await host.getByRole("button", { name: "Join the room" }).click();
    await host.getByRole("button", { name: "Start the video call" }).click();
    await expect(host.getByRole("button", { name: "Start recording" })).toBeDisabled();

    // Avery sees the meeting straight away, agrees to recording in the waiting room, and is admitted.
    await signIn(avery, `avery@${DOMAIN}`);
    await avery.goto("/portal");
    await avery.getByRole("link", { name: "Join your interview now" }).click();
    await avery.getByRole("button", { name: "I agree to this interview being recorded" }).click();
    await expect(avery.getByText("You agreed to this interview being recorded.")).toBeVisible();
    await host.getByRole("button", { name: "Admit applicant" }).click();
    await avery.getByRole("button", { name: "Join the video call" }).click();
    await expect(host.locator('[data-call-tile="remote"][data-state="connected"]')).toHaveCount(1, { timeout: 20_000 });

    // Recording: allowed now; everyone sees it; stopping saves the file on the host's computer.
    const record = host.getByRole("button", { name: "Start recording" });
    await expect(record).toBeEnabled({ timeout: 10_000 });
    await record.click();
    await expect(host.getByText("Recording: this call is being recorded")).toBeVisible();
    await expect(avery.getByText("Recording: this call is being recorded")).toBeVisible({ timeout: 10_000 });
    await host.waitForTimeout(3000);
    const [download] = await Promise.all([host.waitForEvent("download"), host.getByRole("button", { name: "Stop recording and save" }).click()]);
    expect(download.suggestedFilename()).toMatch(/^interview-avery-chen-.*\.(webm|mp4)$/);
    const path = await download.path();
    const { statSync } = await import("node:fs");
    expect(statSync(path!).size).toBeGreaterThan(10_000);
    await expect(host.getByText("Recording saved to this computer", { exact: false })).toBeVisible();
    await expect(avery.getByText("Recording: this call is being recorded")).toHaveCount(0, { timeout: 10_000 });

    const audit = await sql`select action from hub.audit_events where target_id = ${interviewId} and action like 'meeting.%' order by id`;
    expect(audit.map((r) => r.action)).toEqual(expect.arrayContaining(["meeting.started", "meeting.recording_consented", "meeting.recording_started", "meeting.recording_stopped"]));
  } finally {
    await Promise.all([hostCtx.close(), appCtx.close()]);
    await sql`update hub.interviews set status = 'cancelled' where status in ('scheduled', 'in_progress') and slot_id is null
              and application_id in (select a.id from hub.applications a join hub_auth.users u on u.id = a.applicant_user_id where u.email = ${`avery@${DOMAIN}`})`;
    await sql`update hub.cycles set min_interviewers = 2 where status = 'open'`;
    await sql.end();
  }
});
