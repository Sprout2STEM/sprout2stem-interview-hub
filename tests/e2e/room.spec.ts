import { expect, test } from "@playwright/test";
import { DOMAIN, adminSql, signIn } from "./helpers";

test("the applicant is admitted only when two assigned interviewers are present", async ({ browser }) => {
  // Move Casey's synthetic interview into the room window (opens 15 minutes before the start).
  const sql = adminSql();
  const [interview] = await sql<{ id: string }[]>`
    update hub.interviews i set starts_at = now() + interval '5 minutes', ends_at = now() + interval '45 minutes'
    from hub.applications a join hub_auth.users u on u.id = a.applicant_user_id
    where i.application_id = a.id and u.email = ${`casey@${DOMAIN}`} and i.status = 'scheduled'
    returning i.id`;
  await sql.end();
  expect(interview, "Casey's seeded interview").toBeTruthy();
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
  const sql = adminSql();
  const [interview] = await sql<{ id: string }[]>`
    select i.id from hub.interviews i join hub.applications a on a.id = i.application_id join hub_auth.users u on u.id = a.applicant_user_id
    where u.email = ${`casey@${DOMAIN}`} and i.status in ('scheduled', 'in_progress')`;
  await sql.end();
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
