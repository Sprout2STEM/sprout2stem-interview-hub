import { expect, test } from "@playwright/test";
import { DOMAIN, resetCaseyInterview, signIn } from "./helpers";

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
