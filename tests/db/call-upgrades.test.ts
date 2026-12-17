// Migration 0023: Sprout2STEM meeting links (a call with no request, joined through a named link),
// the relay's quick "anything new?" check, and the admin's call controls (lock, remove, mute everyone),
// plus private interview notes. Enforced by the database.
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
async function newRequest(first = "Robin"): Promise<string> {
  const [req] = await db((tx) => tx<{ id: string }[]>`
    select id from hub.submit_open_request(${s.tracks.tutoring}, ${first}, 'Testperson', ${`${first.toLowerCase()}.${uid()}@example.test`}, '10', null,
      '18_plus', null, 'Evenings', ${tx.json({ [s.questions.common]: "Yes", [s.questions.tutoring]: "Math" } as never)}, 'test-v1')`);
  return req!.id;
}
async function newCall(): Promise<{ call: string; invite: string; request: string }> {
  const request = await newRequest();
  const invite = `invite-${uid()}`;
  const [row] = await db((tx) => tx<{ id: string }[]>`select hub.admin_start_call(${session}, ${request}, ${uid()}, ${invite}, 'Interview: Robin T.') as id`);
  return { call: row!.id, invite, request };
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
  db((tx) => tx<{ state: string; kind: string; locked: boolean; call_kind: string; people: { id: string; state: string }[] }[]>`
    select * from hub.call_me(${call}, ${who.person}, ${who.secret})`).then((r) => r[0]!);
const fetch = (call: string, who: Who, after = 0) =>
  db((tx) => tx<{ id: string; from_person: string | null; kind: string; payload: Record<string, unknown> }[]>`
    select * from hub.call_fetch(${call}, ${who.person}, ${who.secret}, ${after})`);
const news = (call: string, who: Who, after = 0) =>
  db((tx) => tx<{ latest: string; stamp: string }[]>`select * from hub.call_news(${call}, ${who.person}, ${who.secret}, ${after})`).then((r) => r[0]!);
const send = (call: string, who: Who, kind: string, payload: object = {}, to: string | null = null) =>
  db((tx) => tx`select hub.call_send(${call}, ${who.person}, ${who.secret}, ${to}, ${kind}, ${tx.json(payload as never)})`);
const admit = (call: string, who: Who) => db((tx) => tx`select hub.admin_admit(${session}, ${call}, ${who.person}, true)`);

const meetingSlug = () => `robotics-weekly-${uid().slice(0, 5)}`;
async function newMeeting(slug = meetingSlug(), name = "Robotics weekly", sess = session): Promise<{ call: string; slug: string }> {
  const [row] = await db((tx) => tx<{ id: string }[]>`
    select hub.admin_create_meeting(${sess}, ${uid()}, ${slug}, ${name}, ${"Plan the build day"}, ${new Date("2026-12-20T22:00:00Z")}) as id`);
  return { call: row!.id, slug };
}
const meetingInfo = (slug: string) =>
  db((tx) => tx<{ id: string; title: string; agenda: string | null; starts_at: Date | null; status: string }[]>`select * from hub.meeting_info(${slug})`);
async function knock(slug: string, name = "Sam"): Promise<Who> {
  const sec = secret();
  const [row] = await db((tx) => tx<{ id: string }[]>`select hub.meeting_ask_to_join(${slug}, ${sec}, ${name}) as id`);
  return { person: row!.id, secret: sec };
}

beforeAll(async () => {
  s = await buildScenario();
  session = await newSession();
});
afterAll(async () => closeAll());

describe("the relay's quick check for news", () => {
  it("names the newest message this person may read, and changes its stamp when someone knocks", async () => {
    const { call, invite } = await newCall();
    const priya = await teamJoin(call);
    const ann = await teamJoin(call, "Ann");
    const before = await news(call, priya);
    await send(call, ann, "chat", { text: "hello" });
    const after = await news(call, priya);
    expect(Number(after.latest)).toBeGreaterThan(Number(before.latest));
    // Your own messages aren't news to you.
    expect(Number((await news(call, ann, Number(after.latest))).latest)).toBe(Number(after.latest));
    await applicantAsks(call, invite);
    expect((await news(call, priya)).stamp).not.toBe(after.stamp);
  });

  it("needs the person's own secret", async () => {
    const { call } = await newCall();
    const priya = await teamJoin(call);
    expect(await errorOf(news(call, { person: priya.person, secret: "wrong-secret-xxxxxxxx" }))).toMatch(/not_authorized/);
  });
});

describe("the admin's call controls", () => {
  it("a locked room turns away new knocks; people already in are unaffected", async () => {
    const { call, invite } = await newCall();
    const priya = await teamJoin(call);
    await db((tx) => tx`select hub.admin_call_lock(${session}, ${call}, true)`);
    expect((await me(call, priya)).locked).toBe(true);
    expect(await errorOf(applicantAsks(call, invite))).toMatch(/locked: /);
    await send(call, priya, "chat", { text: "still here" });
    await db((tx) => tx`select hub.admin_call_lock(${session}, ${call}, false)`);
    await applicantAsks(call, invite);
    expect(await errorOf(db((tx) => tx`select hub.admin_call_lock('nope', ${call}, true)`))).toMatch(/not_authorized/);
  });

  it("removing someone puts them out: their secret can't send, and the others are told they left", async () => {
    const { call, invite } = await newCall();
    const priya = await teamJoin(call);
    const robin = await applicantAsks(call, invite);
    await admit(call, robin);
    await db((tx) => tx`select hub.admin_call_remove(${session}, ${call}, ${robin.person})`);
    expect((await me(call, robin)).state).toBe("left");
    expect(await errorOf(send(call, robin, "chat", { text: "hi" }))).toMatch(/not_authorized/);
    expect((await fetch(call, priya)).some((m) => m.kind === "leave" && m.from_person === robin.person)).toBe(true);
  });

  it("mute everyone reaches everyone but the admin who asked", async () => {
    const { call, invite } = await newCall();
    const priya = await teamJoin(call);
    const robin = await applicantAsks(call, invite);
    await admit(call, robin);
    await db((tx) => tx`select hub.admin_call_mute_all(${session}, ${call}, ${priya.person})`);
    const got = (await fetch(call, robin)).find((m) => m.kind === "mute");
    expect(got?.payload).toEqual({ except: priya.person });
  });
});

describe("private interview notes", () => {
  it("are kept per request and author, replaced when saved again, and only for an admin", async () => {
    const { request } = await newCall();
    const save = (body: string, author = "Priya", sess = session) =>
      db((tx) => tx`select hub.admin_save_call_note(${sess}, ${request}, ${author}, ${body})`);
    await save("Explained the build clearly.");
    await save("Explained the build clearly. Good questions.");
    await save("Calm under pressure.", "Ann");
    const notes = await db((tx) => tx<{ author: string; body: string }[]>`select author, body from hub.admin_call_notes(${session}, ${request}) order by author`);
    expect(notes).toEqual([{ author: "Ann", body: "Calm under pressure." }, { author: "Priya", body: "Explained the build clearly. Good questions." }]);
    expect(await errorOf(save("x", "Priya", "nope"))).toMatch(/not_authorized/);
    expect(await errorOf(save("x".repeat(20_001)))).toMatch(/validation/);
  });
});

describe("Sprout2STEM meeting links", () => {
  it("an admin makes a meeting; anyone with its link sees its name and knocks, and an admin lets them in", async () => {
    const { call, slug } = await newMeeting();
    expect(await meetingInfo(slug)).toEqual([{ id: call, title: "Robotics weekly", agenda: "Plan the build day", starts_at: new Date("2026-12-20T22:00:00Z"), status: "open" }]);
    const priya = await teamJoin(call);
    expect((await me(call, priya)).call_kind).toBe("meeting");
    const sam = await knock(slug, "  Sam  ");
    expect(await me(call, sam)).toMatchObject({ state: "waiting", kind: "guest" });
    await admit(call, sam);
    expect((await me(call, sam)).state).toBe("admitted");
    const listed = await db((tx) => tx<{ id: string; slug: string; status: string }[]>`select id, slug, status from hub.admin_meetings(${session})`);
    expect(listed).toContainEqual({ id: call, slug, status: "open" });
    const [info] = await db((tx) => tx<{ kind: string; request_id: string | null; slug: string }[]>`select kind, request_id, slug from hub.admin_call_info(${session}, ${call})`);
    expect(info).toEqual({ kind: "meeting", request_id: null, slug });
  });

  it("refuses a bad name or link, an unknown link, a locked or ended meeting, and an applicant's way in", async () => {
    expect(await errorOf(newMeeting(meetingSlug(), "   "))).toMatch(/validation: /);
    expect(await errorOf(newMeeting("Not A Slug!"))).toMatch(/validation: /);
    expect(await errorOf(newMeeting(meetingSlug(), "Robotics", "nope"))).toMatch(/not_authorized/);
    expect(await meetingInfo("no-such-meeting-xxxxx")).toEqual([]);
    expect(await errorOf(knock("no-such-meeting-xxxxx"))).toMatch(/not_found/);
    const { call, slug } = await newMeeting();
    expect(await errorOf(knock(slug, " "))).toMatch(/validation: enter your name/);
    expect(await errorOf(applicantAsks(call, "anything"))).toMatch(/not_authorized/);
    await db((tx) => tx`select hub.admin_call_lock(${session}, ${call}, true)`);
    expect(await errorOf(knock(slug))).toMatch(/locked: /);
    await db((tx) => tx`select hub.admin_end_call(${session}, ${call})`);
    expect((await meetingInfo(slug))[0]!.status).toBe("ended");
    expect(await errorOf(knock(slug))).toMatch(/ended/);
  });

  it("deleting a meeting forgets its link", async () => {
    const { call, slug } = await newMeeting();
    await knock(slug);
    await db((tx) => tx`select hub.admin_delete_meeting(${session}, ${call})`);
    expect(await meetingInfo(slug)).toEqual([]);
    const listed = await db((tx) => tx<{ id: string }[]>`select id from hub.admin_meetings(${session})`);
    expect(listed.some((m) => m.id === call)).toBe(false);
  });

  it("two meetings can't share a link", async () => {
    const slug = meetingSlug();
    await newMeeting(slug);
    expect(await errorOf(newMeeting(slug))).toMatch(/conflict/);
  });
});
