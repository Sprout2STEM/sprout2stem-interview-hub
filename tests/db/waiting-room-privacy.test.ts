// Migration 0024: what someone who isn't in a call can learn about it, and how many people can knock on a
// meeting link. From Aakshat Hariharan's review of pull request 3.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, as, closeAll, errorOf, type Tx } from "../helpers/db";
import { buildScenario, type Scenario } from "../helpers/fixtures";

let s: Scenario;
let session: string;
type Who = { person: string; secret: string };
const db = <T extends object>(fn: (tx: Tx) => Promise<T[]>) => as("hub_applicant_rt", { userId: null, chapterId: s.chapterA, actorKind: "applicant" as const }, fn);
const secret = () => `secret-${randomUUID()}`;

async function meeting(): Promise<{ call: string; slug: string }> {
  const slug = `privacy-${randomUUID().slice(0, 8)}`;
  const [row] = await db((tx) => tx<{ id: string }[]>`select hub.admin_create_meeting(${session}, ${randomUUID()}, ${slug}, 'Team check-in', null, null) as id`);
  return { call: row!.id, slug };
}
async function knock(slug: string, name = "Sam"): Promise<Who> {
  const sec = secret();
  const [row] = await db((tx) => tx<{ id: string }[]>`select hub.meeting_ask_to_join(${slug}, ${sec}, ${name}) as id`);
  return { person: row!.id, secret: sec };
}
async function teamJoin(call: string, name: string): Promise<Who> {
  const sec = secret();
  const [row] = await db((tx) => tx<{ id: string }[]>`select hub.admin_join_call(${session}, ${call}, ${name}, ${sec}) as id`);
  return { person: row!.id, secret: sec };
}
const answer = (call: string, who: Who, yes: boolean) => db((tx) => tx`select hub.admin_admit(${session}, ${call}, ${who.person}, ${yes})`);
const me = (call: string, who: Who) =>
  db((tx) => tx<{ state: string; backup_url: string | null; people: { name: string; state: string }[] }[]>`
    select * from hub.call_me(${call}, ${who.person}, ${who.secret})`).then((r) => r[0]!);
const stamp = (call: string, who: Who) =>
  db((tx) => tx<{ stamp: string }[]>`select stamp from hub.call_news(${call}, ${who.person}, ${who.secret}, 0)`).then((r) => r[0]!.stamp);
const names = async (call: string, who: Who) => (await me(call, who)).people.map((p) => p.name).sort();

beforeAll(async () => {
  s = await buildScenario();
  session = `session-${randomUUID()}`;
  await admin()`insert into hub_auth.admin_sessions (token_hash, expires_at) values (${session}, now() + interval '1 hour')`;
});
afterAll(async () => closeAll());

describe("people who aren't in the call", () => {
  it("don't get anyone's name while they wait, and do once they're let in", async () => {
    const { call, slug } = await meeting();
    await teamJoin(call, "Priya");
    const sam = await knock(slug);
    expect((await me(call, sam)).state).toBe("waiting");
    expect(await names(call, sam)).toEqual([]);
    await answer(call, sam, true);
    expect(await names(call, sam)).toEqual(["Priya", "Sam"]);
  });

  it("get nobody's name after they're turned away or removed", async () => {
    const { call, slug } = await meeting();
    await teamJoin(call, "Priya");
    const denied = await knock(slug, "Dee");
    await answer(call, denied, false);
    expect((await me(call, denied)).state).toBe("denied");
    expect(await names(call, denied)).toEqual([]);
    const removed = await knock(slug, "Rae");
    await answer(call, removed, true);
    await db((tx) => tx`select hub.admin_call_remove(${session}, ${call}, ${removed.person})`);
    expect((await me(call, removed)).state).toBe("left");
    expect(await names(call, removed)).toEqual([]);
  });

  it("can't tell from the news check that someone came or went", async () => {
    const { call, slug } = await meeting();
    const sam = await knock(slug);
    const before = await stamp(call, sam);
    const priya = await teamJoin(call, "Priya");
    expect(await stamp(call, sam)).toBe(before);
    // The team still hears about every knock, and the person who knocked about being let in.
    const team = await stamp(call, priya);
    await knock(slug, "Ann");
    expect(await stamp(call, priya)).not.toBe(team);
    await answer(call, sam, true);
    expect(await stamp(call, sam)).not.toBe(before);
  });

  it("keep the backup link while they wait, and lose it once turned away", async () => {
    const { call, slug } = await meeting();
    await admin()`update hub.open_calls set backup_url = 'https://meet.google.com/abc-defg-hij' where id = ${call}`;
    const sam = await knock(slug);
    expect((await me(call, sam)).backup_url).toBe("https://meet.google.com/abc-defg-hij");
    await answer(call, sam, false);
    expect((await me(call, sam)).backup_url).toBeNull();
  });
});

describe("how many people can knock on a meeting", () => {
  const fill = (call: string, n: number, state: string, seen: string) => admin()`
    insert into hub.open_call_people (call_id, kind, name, secret_hash, state, last_seen_at)
    select ${call}, 'guest', 'Crowd', 'crowd-' || gen_random_uuid(), ${state}, now() - ${seen}::interval from generate_series(1, ${n})`;

  it("two people using up their own allowance don't shut out a real guest", async () => {
    const { call, slug } = await meeting();
    await fill(call, 20, "waiting", "0 seconds"); // two networks at 10 each (the app's limit per network)
    await fill(call, 60, "denied", "5 minutes");
    await knock(slug, "Real guest");
  });

  it("still stops at 40 waiting at once, and at 200 in ten minutes", async () => {
    const busy = await meeting();
    await fill(busy.call, 40, "waiting", "0 seconds");
    expect(await errorOf(knock(busy.slug))).toMatch(/full: /);
    const flooded = await meeting();
    await fill(flooded.call, 200, "denied", "5 minutes");
    expect(await errorOf(knock(flooded.slug))).toMatch(/full: /);
  });
});
