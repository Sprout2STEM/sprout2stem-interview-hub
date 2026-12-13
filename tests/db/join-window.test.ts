// Joining closes 10 minutes after a booked interview's end (migration 0022): the applicant's link,
// the team link and the admin's join all refuse; calls without a booked time stay open.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, as, closeAll, errorOf, type Tx } from "../helpers/db";
import { buildScenario, type Scenario } from "../helpers/fixtures";

let s: Scenario;
let session: string;
const ctx = () => ({ userId: null, chapterId: s.chapterA, actorKind: "applicant" as const });
const db = <T extends object>(fn: (tx: Tx) => Promise<T[]>) => as("hub_applicant_rt", ctx(), fn);
const uid = () => randomUUID();
const secret = () => `secret-${randomUUID()}`;

/** A call whose interview ended `minutesAgo` minutes ago (30 minutes long), or with no time at all. */
async function callEnded(minutesAgo: number | null): Promise<{ call: string; invite: string; team: string }> {
  const [req] = await db((tx) => tx<{ id: string }[]>`
    select id from hub.submit_open_request(${s.tracks.tutoring}, 'Robin', 'Testperson', ${`robin.${uid()}@example.test`}, '10', null,
      '18_plus', null, 'Evenings', ${tx.json({ [s.questions.common]: "Yes", [s.questions.tutoring]: "Math" } as never)}, 'test-v1')`);
  const invite = `invite-${uid()}`;
  const team = `team-${uid()}`;
  const [row] = await db((tx) => tx<{ id: string }[]>`select hub.admin_start_call(${session}, ${req!.id}, ${uid()}, ${invite}, 'Interview: Robin T.') as id`);
  await db((tx) => tx`select hub.admin_new_team_link(${session}, ${row!.id}, 1, ${team})`);
  if (minutesAgo !== null) {
    await admin()`update hub.open_calls set starts_at = now() - ${(minutesAgo + 30) * 60} * interval '1 second',
                                             ends_at = now() - ${minutesAgo * 60} * interval '1 second' where id = ${row!.id}`;
  }
  return { call: row!.id, invite, team };
}
const applicantAsks = (call: string, invite: string) => db((tx) => tx`select * from hub.applicant_ask_to_join(${call}, ${invite}, ${secret()})`);
const guestAsks = (call: string, team: string) => db((tx) => tx`select hub.team_ask_to_join(${call}, ${team}, ${secret()}, 'Sam')`);
const adminJoins = (call: string) => db((tx) => tx`select hub.admin_join_call(${session}, ${call}, 'Priya', ${secret()})`);

beforeAll(async () => {
  s = await buildScenario();
  session = `session-${randomUUID()}`;
  await admin()`insert into hub_auth.admin_sessions (token_hash, expires_at) values (${session}, ${new Date(Date.now() + 3_600_000)})`;
});
afterAll(async () => closeAll());

describe("joining closes after the interview's time", () => {
  it("refuses everyone more than 10 minutes after the end", async () => {
    const { call, invite, team } = await callEnded(15);
    expect(await errorOf(applicantAsks(call, invite))).toMatch(/over: this interview's time is over/);
    expect(await errorOf(guestAsks(call, team))).toMatch(/over: this interview's time is over/);
    expect(await errorOf(adminJoins(call))).toMatch(/over: this interview's time is over/);
  });

  it("still lets people in during the 10 minutes after the end", async () => {
    const { call, invite, team } = await callEnded(5);
    await applicantAsks(call, invite);
    await guestAsks(call, team);
    await adminJoins(call);
  });

  it("never closes a call that has no booked time", async () => {
    const { call, invite, team } = await callEnded(null);
    await applicantAsks(call, invite);
    await guestAsks(call, team);
    await adminJoins(call);
  });

  it("tells the team link page when the interview ends", async () => {
    const { call, team } = await callEnded(15);
    const [info] = await db((tx) => tx<{ status: string; ends_at: Date | null }[]>`select * from hub.team_invite_info(${call}, ${team})`);
    expect(info!.status).toBe("open");
    expect(info!.ends_at).toBeInstanceOf(Date);
  });
});
