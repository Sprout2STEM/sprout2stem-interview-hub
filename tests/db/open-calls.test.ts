// Interview calls with a waiting room (migration 0015), enforced by the database.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, as, closeAll, errorOf, type Tx } from "../helpers/db";
import { buildScenario, type Scenario } from "../helpers/fixtures";

let s: Scenario;
let request: string;
let session: string;
const ctx = () => ({ userId: null, chapterId: s.chapterA, actorKind: "applicant" as const });
const db = <T extends object>(fn: (tx: Tx) => Promise<T[]>) => as("hub_applicant_rt", ctx(), fn);
const uid = () => randomUUID();
const secret = () => `secret-${randomUUID()}`;

async function newSession(expired = false): Promise<string> {
  const hash = `session-${randomUUID()}`;
  await admin()`insert into hub_auth.admin_sessions (token_hash, expires_at) values (${hash}, ${new Date(Date.now() + (expired ? -1000 : 3_600_000))})`;
  return hash;
}

async function newRequest(first = "Robin"): Promise<string> {
  const [row] = await db((tx) => tx<{ id: string }[]>`
    select id from hub.submit_open_request(${s.tracks.tutoring}, ${first}, 'Testperson', ${`${first.toLowerCase()}.${uid()}@example.test`}, '10', null,
      '18_plus', null, 'Evenings', ${tx.json({ [s.questions.common]: "Yes", [s.questions.tutoring]: "Math" } as never)}, 'test-v1')`);
  return row!.id;
}

async function startCall(req = request, invite = `invite-${uid()}`): Promise<{ call: string; invite: string }> {
  const [row] = await db((tx) => tx<{ id: string }[]>`select hub.admin_start_call(${session}, ${req}, ${uid()}, ${invite}, 'Interview: Robin T.') as id`);
  return { call: row!.id, invite };
}

async function teamJoin(call: string, name = "Priya") {
  const sec = secret();
  const [row] = await db((tx) => tx<{ id: string }[]>`select hub.admin_join_call(${session}, ${call}, ${name}, ${sec}) as id`);
  return { person: row!.id, secret: sec };
}

async function ask(call: string, invite: string) {
  const sec = secret();
  const [row] = await db((tx) => tx<{ person: string; name: string }[]>`select * from hub.applicant_ask_to_join(${call}, ${invite}, ${sec})`);
  return { person: row!.person, name: row!.name, secret: sec };
}

const send = (call: string, who: { person: string; secret: string }, to: string | null, kind: string, payload: object = {}) =>
  db((tx) => tx`select hub.call_send(${call}, ${who.person}, ${who.secret}, ${to}, ${kind}, ${tx.json(payload as never)}) as id`);
const fetchSignals = (call: string, who: { person: string; secret: string }, after = 0) =>
  db((tx) => tx<{ id: string; from_person: string; kind: string }[]>`select * from hub.call_fetch(${call}, ${who.person}, ${who.secret}, ${after})`);
const me = (call: string, who: { person: string; secret: string }) =>
  db((tx) => tx<{ state: string; call_status: string; people: { name: string; state: string }[] }[]>`select * from hub.call_me(${call}, ${who.person}, ${who.secret})`);

beforeAll(async () => {
  s = await buildScenario();
  session = await newSession();
  request = await newRequest();
});
afterAll(async () => closeAll());

describe("interview calls", () => {
  it("only a live admin session can start, admit and end", async () => {
    const expired = await newSession(true);
    expect(await errorOf(db((tx) => tx`select hub.admin_start_call(${expired}, ${request}, ${uid()}, 'x', 'T')`))).toMatch(/not_authorized/);
    const { call, invite } = await startCall();
    const applicant = await ask(call, invite);
    expect(await errorOf(db((tx) => tx`select hub.admin_admit('nope', ${call}, ${applicant.person}, true)`))).toMatch(/not_authorized/);
    expect(await errorOf(db((tx) => tx`select hub.admin_end_call('nope', ${call})`))).toMatch(/not_authorized/);
    expect(await errorOf(db((tx) => tx`select hub.admin_join_call('nope', ${call}, 'X', ${secret()})`))).toMatch(/not_authorized/);
  });

  it("starting twice reopens the same call", async () => {
    const req = await newRequest("Sam");
    const first = await startCall(req);
    const second = await startCall(req);
    expect(second.call).toBe(first.call);
  });

  it("the invite must match", async () => {
    const { call } = await startCall();
    expect(await errorOf(ask(call, "wrong-invite"))).toMatch(/not_authorized/);
  });

  it("the invite page learns the applicant's name and whether the call is open, only with the right invite", async () => {
    const { call, invite } = await startCall(await newRequest("Noa"));
    const info = (key: string) => db((tx) => tx<{ name: string; status: string }[]>`select * from hub.call_invite_info(${call}, ${key})`);
    expect(await info(invite)).toEqual([{ name: "Noa T.", status: "open", starts_at: null, ends_at: null, timezone: "America/New_York" }]);
    expect(await info("wrong-invite")).toEqual([]);
    await db((tx) => tx`select hub.admin_end_call(${session}, ${call})`);
    expect((await info(invite))[0]!.status).toBe("ended");
  });

  it("a waiting applicant gets no call signals, only being let in", async () => {
    const req = await newRequest("Kai");
    const { call, invite } = await startCall(req);
    const team = await teamJoin(call);
    const applicant = await ask(call, invite);
    expect(applicant.name).toBe("Kai T.");
    expect((await me(call, applicant))[0]!.state).toBe("waiting");
    await send(call, team, null, "join", { label: "Priya" });
    expect(await fetchSignals(call, applicant)).toEqual([]);
    expect(await errorOf(send(call, applicant, null, "join"))).toMatch(/not_authorized/);
    // The team sees them waiting.
    expect((await me(call, team))[0]!.people.map((p) => `${p.name}:${p.state}`)).toContain("Kai T.:waiting");

    await db((tx) => tx`select hub.admin_admit(${session}, ${call}, ${applicant.person}, true)`);
    const after = await fetchSignals(call, applicant);
    expect(after.map((x) => x.kind)).toEqual(["admitted"]);
    await send(call, team, null, "join", { label: "Priya" });
    const later = await fetchSignals(call, applicant, Number(after[0]!.id));
    expect(later.map((x) => x.kind)).toEqual(["join"]);
  });

  it("admitting twice is harmless", async () => {
    const { call, invite } = await startCall(await newRequest("Lee"));
    const applicant = await ask(call, invite);
    await db((tx) => tx`select hub.admin_admit(${session}, ${call}, ${applicant.person}, true)`);
    await db((tx) => tx`select hub.admin_admit(${session}, ${call}, ${applicant.person}, true)`);
    expect((await fetchSignals(call, applicant)).filter((x) => x.kind === "admitted")).toHaveLength(1);
  });

  it("denied and ended stop everything", async () => {
    const { call, invite } = await startCall(await newRequest("Ari"));
    const team = await teamJoin(call);
    const denied = await ask(call, invite);
    await db((tx) => tx`select hub.admin_admit(${session}, ${call}, ${denied.person}, false)`);
    expect((await fetchSignals(call, denied)).map((x) => x.kind)).toEqual(["denied"]);
    expect(await errorOf(send(call, denied, null, "join"))).toMatch(/not_authorized/);

    const again = await ask(call, invite);
    await db((tx) => tx`select hub.admin_end_call(${session}, ${call})`);
    expect((await fetchSignals(call, again)).map((x) => x.kind)).toEqual(["ended"]);
    expect((await me(call, again))[0]!.call_status).toBe("ended");
    expect(await errorOf(send(call, team, null, "join"))).toMatch(/ended/);
    expect(await errorOf(ask(call, invite))).toMatch(/ended/);
  });

  it("a new ask replaces the old applicant", async () => {
    const { call, invite } = await startCall(await newRequest("Max"));
    const first = await ask(call, invite);
    await ask(call, invite);
    const [row] = await admin()<{ state: string }[]>`select state from hub.open_call_people where id = ${first.person}`;
    expect(row!.state).toBe("left");
  });

  it("a fifth person is refused", async () => {
    const { call, invite } = await startCall(await newRequest("Jo"));
    for (const n of ["A", "B", "C"]) await teamJoin(call, n);
    const applicant = await ask(call, invite);
    await db((tx) => tx`select hub.admin_admit(${session}, ${call}, ${applicant.person}, true)`);
    expect(await errorOf(teamJoin(call, "E"))).toMatch(/full/);
  });

  it("a wrong secret is refused", async () => {
    const { call } = await startCall(await newRequest("Pat"));
    const team = await teamJoin(call);
    const wrong = { person: team.person, secret: "not-the-secret" };
    expect(await errorOf(me(call, wrong))).toMatch(/not_authorized/);
    expect(await errorOf(send(call, wrong, null, "join"))).toMatch(/not_authorized/);
    expect(await errorOf(fetchSignals(call, wrong))).toMatch(/not_authorized/);
  });

  it("the public role can't read the tables", async () => {
    for (const t of ["open_calls", "open_call_people", "open_call_signals"]) {
      expect(await errorOf(db((tx) => tx`select * from ${tx("hub." + t)}`))).toMatch(/permission denied|does not exist/);
    }
  });
});
