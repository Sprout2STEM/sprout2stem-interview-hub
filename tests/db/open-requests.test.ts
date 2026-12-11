// Open interview requests (no accounts) and the /admin session check, enforced by the database.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, as, closeAll, errorOf, type Tx } from "../helpers/db";
import { buildScenario, type Scenario } from "../helpers/fixtures";

let s: Scenario;
const publicCtx = () => ({ userId: null, chapterId: s.chapterA, actorKind: "applicant" as const });

interface RequestInput {
  track?: string;
  age?: string;
  guardian?: string | null;
  answers?: Record<string, unknown>;
}

function submit(input: RequestInput = {}) {
  const answers = input.answers ?? { [s.questions.common]: "I love teaching.", [s.questions.tutoring]: "Math" };
  return as("hub_applicant_rt", publicCtx(), (tx: Tx) => tx<{ id: string; reference: string }[]>`
    select * from hub.submit_open_request(${input.track ?? s.tracks.tutoring}, 'Robin', 'Testperson', ${`robin.${s.suffix}@example.test`},
      '10', null, ${input.age ?? "18_plus"}, ${input.guardian ?? null}, 'Weekday evenings', ${tx.json(answers as never)}, 'test-v1')`);
}

const adminCall = <T extends object>(fn: (tx: Tx) => Promise<T[]>) => as("hub_applicant_rt", publicCtx(), fn);

async function newSession(state: "live" | "expired" | "revoked"): Promise<string> {
  const hash = `test-hash-${randomUUID()}`;
  const expires = state === "expired" ? new Date(Date.now() - 1000) : new Date(Date.now() + 3_600_000);
  await admin()`insert into hub_auth.admin_sessions (token_hash, expires_at, revoked_at)
                values (${hash}, ${expires}, ${state === "revoked" ? new Date() : null})`;
  return hash;
}

beforeAll(async () => {
  s = await buildScenario();
});
afterAll(async () => closeAll());

describe("open interview requests", () => {
  it("stores a valid request and returns a reference", async () => {
    const [row] = await submit();
    expect(Number(row!.reference)).toBeGreaterThan(0);
    const [stored] = await admin()<{ email: string; answers: { label: string; answer: unknown }[] }[]>`
      select email, answers from hub.open_requests where id = ${row!.id}`;
    expect(stored!.email).toBe(`robin.${s.suffix}@example.test`);
    expect(stored!.answers.map((a) => a.label)).toEqual(["Why Sprout2STEM?", "Favourite subject"]);
  });

  it("refuses a missing required answer, an over-long answer, an unknown question, and 13-17 without a guardian", async () => {
    expect(await errorOf(submit({ answers: { [s.questions.common]: "Yes" } }))).toMatch(/validation/);
    expect(await errorOf(submit({ answers: { [s.questions.common]: "x".repeat(20_000), [s.questions.tutoring]: "Math" } }))).toMatch(/validation/);
    expect(await errorOf(submit({ answers: { [s.questions.common]: "Yes", [s.questions.tutoring]: "Math", [randomUUID()]: "?" } }))).toMatch(/validation/);
    expect(await errorOf(submit({ age: "13_17", guardian: null }))).toMatch(/validation/);
    expect(await submit({ age: "13_17", guardian: `parent.${s.suffix}@example.test` })).toHaveLength(1);
  });

  it("asks only the chosen department's questions", async () => {
    // Outreach has no questions of its own, so the tutoring answer is not expected (and not allowed).
    expect(await errorOf(submit({ track: s.tracks.outreach }))).toMatch(/validation/);
    expect(await submit({ track: s.tracks.outreach, answers: { [s.questions.common]: "Yes" } })).toHaveLength(1);
  });

  it("stores a double-submitted request once (same submission key)", async () => {
    const key = randomUUID();
    const twice = () => as("hub_applicant_rt", publicCtx(), (tx: Tx) => tx<{ id: string; reference: string }[]>`
      select * from hub.submit_open_request(${s.tracks.tutoring}, 'Kai', 'Testperson', ${`kai.${s.suffix}@example.test`}, '11', null,
        '18_plus', null, 'Mornings', ${tx.json({ [s.questions.common]: "Yes", [s.questions.tutoring]: "Art" } as never)}, 'test-v1', ${key})`);
    const [first, second] = await Promise.all([twice(), twice()]);
    expect(second![0]!.id).toBe(first![0]!.id);
    const [{ n }] = await admin()<[{ n: number }]>`select count(*)::int as n from hub.open_requests where submission_key = ${key}`;
    expect(n).toBe(1);
  });

  it("refuses when the round isn't open", async () => {
    const sql = admin();
    await sql`update hub.cycles set status = 'reviewing' where id = ${s.cycleA}`;
    try {
      expect(await errorOf(submit())).toMatch(/closed/);
    } finally {
      await sql`update hub.cycles set status = 'open' where id = ${s.cycleA}`;
    }
  });

  it("can't be read directly by the public role", async () => {
    expect(await errorOf(adminCall((tx) => tx`select * from hub.open_requests`))).toMatch(/permission denied/);
  });
});

describe("admin request functions", () => {
  it("refuse without a live admin session", async () => {
    const [row] = await submit();
    for (const hash of ["not-a-session", await newSession("expired"), await newSession("revoked")]) {
      expect(await errorOf(adminCall((tx) => tx`select * from hub.admin_list_requests(${hash}, false)`))).toMatch(/not_authorized/);
      expect(await errorOf(adminCall((tx) => tx`select * from hub.admin_get_request(${hash}, ${row!.id})`))).toMatch(/not_authorized/);
      expect(await errorOf(adminCall((tx) => tx`select hub.admin_set_handled(${hash}, ${row!.id}, true)`))).toMatch(/not_authorized/);
      expect(await errorOf(adminCall((tx) => tx`select hub.admin_delete_request(${hash}, ${row!.id})`))).toMatch(/not_authorized/);
    }
  });

  it("list, show, mark handled and delete with a live session", async () => {
    const [row] = await submit();
    const hash = await newSession("live");
    const listed = await adminCall((tx) => tx<{ id: string; handled_at: Date | null }[]>`select * from hub.admin_list_requests(${hash}, false)`);
    expect(listed.map((r) => r.id)).toContain(row!.id);
    const [shown] = await adminCall((tx) => tx<{ first_name: string; answers: unknown[] }[]>`select * from hub.admin_get_request(${hash}, ${row!.id})`);
    expect(shown!.first_name).toBe("Robin");

    await adminCall((tx) => tx`select hub.admin_set_handled(${hash}, ${row!.id}, true)`);
    const onlyNew = await adminCall((tx) => tx<{ id: string }[]>`select * from hub.admin_list_requests(${hash}, true)`);
    expect(onlyNew.map((r) => r.id)).not.toContain(row!.id);

    await adminCall((tx) => tx`select hub.admin_delete_request(${hash}, ${row!.id})`);
    const [{ n }] = await admin()<[{ n: number }]>`select count(*)::int as n from hub.open_requests where id = ${row!.id}`;
    expect(n).toBe(0);
  });
});
