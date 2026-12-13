// Chat inside interview calls (migration 0021): messages travel like the call's setup messages, only
// between people who are in the call, and the database checks their length and pace.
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

async function newCall(): Promise<{ call: string; invite: string }> {
  const [req] = await db((tx) => tx<{ id: string }[]>`
    select id from hub.submit_open_request(${s.tracks.tutoring}, 'Robin', 'Testperson', ${`robin.${uid()}@example.test`}, '10', null,
      '18_plus', null, 'Evenings', ${tx.json({ [s.questions.common]: "Yes", [s.questions.tutoring]: "Math" } as never)}, 'test-v1')`);
  const invite = `invite-${uid()}`;
  const [row] = await db((tx) => tx<{ id: string }[]>`select hub.admin_start_call(${session}, ${req!.id}, ${uid()}, ${invite}, 'Interview: Robin T.') as id`);
  return { call: row!.id, invite };
}
async function teamJoin(call: string, name: string): Promise<Who> {
  const sec = secret();
  const [row] = await db((tx) => tx<{ id: string }[]>`select hub.admin_join_call(${session}, ${call}, ${name}, ${sec}) as id`);
  return { person: row!.id, secret: sec };
}
async function applicantAsks(call: string, invite: string): Promise<Who> {
  const sec = secret();
  const [row] = await db((tx) => tx<{ person: string }[]>`select * from hub.applicant_ask_to_join(${call}, ${invite}, ${sec})`);
  return { person: row!.person, secret: sec };
}
const say = (call: string, who: Who, text: string, to: string | null = null) =>
  db((tx) => tx`select hub.call_send(${call}, ${who.person}, ${who.secret}, ${to}, 'chat', ${tx.json({ text } as never)}) as id`);
const chats = (call: string, who: Who) =>
  db((tx) => tx<{ kind: string; from_person: string; payload: { text: string } }[]>`select * from hub.call_fetch(${call}, ${who.person}, ${who.secret}, 0)`)
    .then((rows) => rows.filter((r) => r.kind === "chat"));

beforeAll(async () => {
  s = await buildScenario();
  session = `session-${randomUUID()}`;
  await admin()`insert into hub_auth.admin_sessions (token_hash, expires_at) values (${session}, ${new Date(Date.now() + 3_600_000)})`;
});
afterAll(async () => closeAll());

describe("chat in interview calls", () => {
  it("reaches everyone in the call, and nobody still waiting", async () => {
    const { call, invite } = await newCall();
    const priya = await teamJoin(call, "Priya");
    const sam = await teamJoin(call, "Sam");
    const robin = await applicantAsks(call, invite);
    await say(call, priya, "  Welcome!  ");
    const got = await chats(call, sam);
    expect(got.map((c) => [c.from_person, c.payload.text])).toEqual([[priya.person, "Welcome!"]]);
    expect(await chats(call, robin)).toEqual([]);
    expect(await errorOf(say(call, robin, "Hello?"))).toMatch(/not_authorized/);
  });

  it("refuses blank and over-long messages, and private ones", async () => {
    const { call } = await newCall();
    const priya = await teamJoin(call, "Priya");
    const sam = await teamJoin(call, "Sam");
    expect(await errorOf(say(call, priya, "   "))).toMatch(/validation: write a message/);
    expect(await errorOf(say(call, priya, "x".repeat(501)))).toMatch(/validation: messages can be up to 500 characters/);
    await say(call, priya, "x".repeat(500));
    expect(await errorOf(say(call, priya, "just you", sam.person))).toMatch(/validation: chat goes to everyone/);
  });

  it("allows 20 messages a minute", async () => {
    const { call } = await newCall();
    const priya = await teamJoin(call, "Priya");
    for (let i = 0; i < 20; i++) await say(call, priya, `message ${i}`);
    expect(await errorOf(say(call, priya, "one too many"))).toMatch(/rate_limited/);
  });
});
