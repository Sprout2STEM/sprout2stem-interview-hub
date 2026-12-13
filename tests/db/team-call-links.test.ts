// Team links for interview calls (migration 0020): another team member opens the link, asks to join
// as an invited person ('guest'), and only an admin lets them in. Enforced by the database.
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
type Who = { person: string; secret: string };

async function newSession(expired = false): Promise<string> {
  const hash = `session-${randomUUID()}`;
  await admin()`insert into hub_auth.admin_sessions (token_hash, expires_at) values (${hash}, ${new Date(Date.now() + (expired ? -1000 : 3_600_000))})`;
  return hash;
}

async function newCall(first = "Robin"): Promise<{ call: string; invite: string }> {
  const [req] = await db((tx) => tx<{ id: string }[]>`
    select id from hub.submit_open_request(${s.tracks.tutoring}, ${first}, 'Testperson', ${`${first.toLowerCase()}.${uid()}@example.test`}, '10', null,
      '18_plus', null, 'Evenings', ${tx.json({ [s.questions.common]: "Yes", [s.questions.tutoring]: "Math" } as never)}, 'test-v1')`);
  const invite = `invite-${uid()}`;
  const [row] = await db((tx) => tx<{ id: string }[]>`select hub.admin_start_call(${session}, ${req!.id}, ${uid()}, ${invite}, 'Interview: Robin T.') as id`);
  return { call: row!.id, invite };
}

const version = (call: string, sess = session) =>
  db((tx) => tx<{ v: number }[]>`select hub.admin_team_link_version(${sess}, ${call}) as v`).then((r) => r[0]!.v);
const newLink = (call: string, v: number, hash: string, sess = session) =>
  db((tx) => tx`select hub.admin_new_team_link(${sess}, ${call}, ${v}, ${hash})`);
const info = (call: string, hash: string) =>
  db((tx) => tx<{ title: string; status: string }[]>`select * from hub.team_invite_info(${call}, ${hash})`);
async function guestAsks(call: string, hash: string, name = "Sam"): Promise<Who> {
  const sec = secret();
  const [row] = await db((tx) => tx<{ id: string }[]>`select hub.team_ask_to_join(${call}, ${hash}, ${sec}, ${name}) as id`);
  return { person: row!.id, secret: sec };
}
async function teamJoin(call: string, name = "Priya"): Promise<Who> {
  const sec = secret();
  const [row] = await db((tx) => tx<{ id: string }[]>`select hub.admin_join_call(${session}, ${call}, ${name}, ${sec}) as id`);
  return { person: row!.id, secret: sec };
}
async function applicantAsks(call: string, invite: string): Promise<Who> {
  const sec = secret();
  const [row] = await db((tx) => tx<{ person: string }[]>`select * from hub.applicant_ask_to_join(${call}, ${invite}, ${sec})`);
  return { person: row!.person, secret: sec };
}
const me = (call: string, who: Who) =>
  db((tx) => tx<{ state: string; kind: string; people: { name: string; kind: string; state: string }[] }[]>`
    select * from hub.call_me(${call}, ${who.person}, ${who.secret})`).then((r) => r[0]!);
const admit = (call: string, who: Who, yes = true) => db((tx) => tx`select hub.admin_admit(${session}, ${call}, ${who.person}, ${yes})`);

beforeAll(async () => {
  s = await buildScenario();
  session = await newSession();
});
afterAll(async () => closeAll());

describe("team links for interview calls", () => {
  it("only an admin session reads or makes the team link", async () => {
    const { call } = await newCall();
    expect(await version(call)).toBe(0);
    const expired = await newSession(true);
    expect(await errorOf(version(call, expired))).toMatch(/not_authorized/);
    expect(await errorOf(newLink(call, 1, `team-${uid()}`, expired))).toMatch(/not_authorized/);
    expect(await version(call)).toBe(0);
  });

  it("a new link replaces the old one", async () => {
    const { call } = await newCall();
    const a = `team-${uid()}`;
    const b = `team-${uid()}`;
    await newLink(call, 1, a);
    expect(await version(call)).toBe(1);
    expect(await info(call, a)).toEqual([{ title: "Interview: Robin T.", status: "open", ends_at: null }]);
    await newLink(call, 2, b);
    expect(await info(call, a)).toEqual([]);
    expect(await errorOf(guestAsks(call, a))).toMatch(/not_authorized/);
    expect(await info(call, b)).toHaveLength(1);
  });

  it("two new links at once: one wins", async () => {
    const { call } = await newCall();
    await newLink(call, 1, `team-${uid()}`);
    expect(await errorOf(newLink(call, 1, `team-${uid()}`))).toMatch(/conflict/);
    expect(await errorOf(newLink(call, 3, `team-${uid()}`))).toMatch(/conflict/);
    expect(await version(call)).toBe(1);
  });

  it("an invited person waits, and only an admin lets them in", async () => {
    const { call } = await newCall();
    const hash = `team-${uid()}`;
    await newLink(call, 1, hash);
    const priya = await teamJoin(call);
    const sam = await guestAsks(call, hash, "  Sam  ");
    expect(await me(call, sam)).toMatchObject({ state: "waiting", kind: "guest" });
    expect((await me(call, priya)).people).toContainEqual({ id: sam.person, name: "Sam", kind: "guest", state: "waiting" });
    expect(await errorOf(db((tx) => tx`select hub.admin_admit('nope', ${call}, ${sam.person}, true)`))).toMatch(/not_authorized/);
    await admit(call, sam);
    expect((await me(call, sam)).state).toBe("admitted");
  });

  it("invited people never see who is waiting", async () => {
    const { call, invite } = await newCall();
    const hash = `team-${uid()}`;
    await newLink(call, 1, hash);
    const sam = await guestAsks(call, hash);
    await admit(call, sam);
    await applicantAsks(call, invite);
    const seen = (await me(call, sam)).people;
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.filter((p) => p.state === "waiting")).toEqual([]);
  });

  it("refuses a blank name, an ended call, and a full call", async () => {
    const { call } = await newCall();
    const hash = `team-${uid()}`;
    await newLink(call, 1, hash);
    expect(await errorOf(guestAsks(call, hash, "   "))).toMatch(/validation: enter your name/);

    for (const n of ["A", "B", "C", "D"]) await teamJoin(call, n);
    const late = await guestAsks(call, hash, "Late");
    expect(await errorOf(admit(call, late))).toMatch(/full/);

    await db((tx) => tx`select hub.admin_end_call(${session}, ${call})`);
    expect(await info(call, hash)).toEqual([{ title: "Interview: Robin T.", status: "ended", ends_at: null }]);
    expect(await errorOf(guestAsks(call, hash))).toMatch(/ended/);
    expect(await errorOf(newLink(call, 2, `team-${uid()}`))).toMatch(/ended/);
  });
});
