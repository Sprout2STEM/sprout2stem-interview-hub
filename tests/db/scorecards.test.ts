// Scorecards and decisions for open interview requests (migration 0018).
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, as, closeAll, errorOf, type Tx } from "../helpers/db";
import { buildScenario, type Scenario } from "../helpers/fixtures";

let s: Scenario;
let session: string;
let criteria: { id: string; name: string }[];
const ctx = () => ({ userId: null, chapterId: s.chapterA, actorKind: "applicant" as const });
const db = <T extends object>(fn: (tx: Tx) => Promise<T[]>) => as("hub_applicant_rt", ctx(), fn);
const uid = () => randomUUID();

async function newRequest(first: string, track = s.tracks.tutoring, guardian: string | null = null): Promise<string> {
  const [row] = await db((tx) => tx<{ id: string }[]>`
    select id from hub.submit_open_request(${track}, ${first}, 'Testperson', ${`${first.toLowerCase()}.${uid()}@example.test`}, '10', null,
      ${guardian ? "13_17" : "18_plus"}, ${guardian}, 'Evenings',
      ${tx.json((track === s.tracks.tutoring ? { [s.questions.common]: "Yes", [s.questions.tutoring]: "Math" } : { [s.questions.common]: "Yes" }) as never)}, 'test-v1')`);
  return row!.id;
}

type Score = { criterion_id: string; score: number | null; note?: string };
const allScored = (score: number): Score[] => criteria.map((c) => ({ criterion_id: c.id, score, note: "" }));
const save = (request: string, scorer: string, scores: Score[], recommendation: string | null, submit: boolean, hash = session) =>
  db((tx) => tx<{ id: string }[]>`
    select hub.admin_save_scorecard(${hash}, ${request}, ${scorer}, ${tx.json(scores as never)}, ${recommendation}, 'Clear and kind.', ${submit}) as id`);
const cards = (request: string) =>
  db((tx) => tx<{ id: string; scorer_name: string; status: string; recommendation: string | null; scores: Score[] }[]>`
    select * from hub.admin_list_scorecards(${session}, ${request})`);
const decision = (request: string) =>
  db((tx) => tx<{ outcome: string | null; note: string; submitted: number; needed: number }[]>`select * from hub.admin_get_decision(${session}, ${request})`);
const decide = (request: string, outcome: string, note = "") =>
  db((tx) => tx<{ first_name: string; email: string; guardian_email: string | null; department: string }[]>`
    select * from hub.admin_decide(${session}, ${request}, ${outcome}, ${note})`);

beforeAll(async () => {
  s = await buildScenario();
  session = `session-${uid()}`;
  await admin()`insert into hub_auth.admin_sessions (token_hash, expires_at) values (${session}, now() + interval '1 hour')`;
  criteria = await admin()<{ id: string; name: string }[]>`select id, name from hub.rubric_criteria where rubric_id = ${s.rubric} order by position`;
});
afterAll(async () => closeAll());

describe("scoring sheet", () => {
  it("is the department's rubric and interview kit", async () => {
    const request = await newRequest("Sheet");
    // Published kits can't change, so give the department a new kit with one question.
    const [q] = await admin()<{ id: string }[]>`
      insert into hub.questions (chapter_id, department_id, prompt, guidance) values (${s.chapterA}, ${s.dept.tutoring}, 'Explain fractions to a nine-year-old.', 'Listen for checks of understanding.') returning id`;
    const [newKit] = await admin()<{ id: string }[]>`insert into hub.kits (chapter_id, department_id, name) values (${s.chapterA}, ${s.dept.tutoring}, 'Tutoring kit v2') returning id`;
    await admin()`insert into hub.kit_items (chapter_id, kit_id, question_id, position, minutes) values (${s.chapterA}, ${newKit!.id}, ${q!.id}, 1, 7)`;
    await admin()`update hub.kits set status = 'published' where id = ${newKit!.id}`;
    await admin()`update hub.tracks set kit_id = ${newKit!.id} where id = ${s.tracks.tutoring}`;

    const rubric = await db((tx) => tx<{ name: string; position: number; levels: { level: number; descriptor: string }[] }[]>`
      select * from hub.admin_request_rubric(${session}, ${request}) order by position`);
    expect(rubric.map((r) => r.name)).toEqual(["Communication", "Teamwork"]);
    expect(rubric[0]!.levels).toEqual([1, 2, 3, 4].map((level) => ({ level, descriptor: `Level ${level}` })));

    const kit = await db((tx) => tx<{ prompt: string; guidance: string; minutes: number }[]>`select * from hub.admin_request_kit(${session}, ${request})`);
    expect(kit).toEqual([{ position: 1, prompt: "Explain fractions to a nine-year-old.", guidance: "Listen for checks of understanding.", minutes: 7 }]);
  });

  it("says when a department has no rubric yet", async () => {
    const request = await newRequest("Norubric", s.tracks.outreach);
    expect(await db((tx) => tx`select * from hub.admin_request_rubric(${session}, ${request})`)).toEqual([]);
    expect(await errorOf(save(request, "Maya", [], null, false))).toMatch(/validation: this department has no rubric yet/);
  });
});

describe("scorecards", () => {
  it("save as a draft with gaps; submitting needs every criterion and a recommendation", async () => {
    const request = await newRequest("Draft");
    await save(request, "Maya", [{ criterion_id: criteria[0]!.id, score: 3 }], null, false);
    const [draft] = await cards(request);
    expect(draft).toMatchObject({ scorer_name: "Maya", status: "draft", recommendation: null });

    expect(await errorOf(save(request, "Maya", [{ criterion_id: criteria[0]!.id, score: 3 }], "yes", true))).toMatch(/validation: score every criterion before submitting/);
    expect(await errorOf(save(request, "Maya", allScored(3), null, true))).toMatch(/validation: choose a recommendation before submitting/);
    expect(await errorOf(save(request, "Maya", allScored(3), "maybe", false))).toMatch(/validation: choose a recommendation/);
    expect(await errorOf(save(request, "Maya", [{ criterion_id: criteria[0]!.id, score: 5 }], null, false))).toMatch(/validation: a score doesn't match this department's rubric/);
    expect(await errorOf(save(request, "Maya", [{ criterion_id: uid(), score: 2 }], null, false))).toMatch(/validation: a score doesn't match this department's rubric/);
    expect(await errorOf(save(request, "   ", allScored(3), "yes", true))).toMatch(/validation: write your name/);

    await save(request, "Maya", allScored(3), "yes", true);
    const [submitted] = await cards(request);
    expect(submitted).toMatchObject({ status: "submitted", recommendation: "yes" });
    expect(submitted!.scores.map((x) => x.score)).toEqual([3, 3]);
  });

  it("keeps one scorecard per name, whatever the capitals", async () => {
    const request = await newRequest("Names");
    await save(request, "Maya", allScored(2), "no", false);
    await save(request, "  maya ", allScored(4), "strong_yes", true);
    const list = await cards(request);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ scorer_name: "maya", status: "submitted", recommendation: "strong_yes" });
  });

  it("can be removed until a decision is sent", async () => {
    const request = await newRequest("Remove");
    const [{ id }] = (await save(request, "Typo", allScored(2), null, false)) as [{ id: string }];
    await db((tx) => tx`select hub.admin_delete_scorecard(${session}, ${id})`);
    expect(await cards(request)).toEqual([]);
  });
});

describe("decisions", () => {
  it("open once the round's minimum interviewers have submitted, and are sent once", async () => {
    const request = await newRequest("Decide");
    expect(await decision(request)).toEqual([{ outcome: null, note: "", decided_at: null, submitted: 0, needed: 2 }]);
    await save(request, "Maya", allScored(3), "yes", true);
    await save(request, "Jordan", allScored(4), null, false); // a draft doesn't count
    expect(await errorOf(decide(request, "accept"))).toMatch(/validation: the decision opens once 2 interviewers have submitted scorecards/);

    await save(request, "Jordan", allScored(4), "strong_yes", true);
    expect(await errorOf(decide(request, "maybe"))).toMatch(/validation: choose a decision/);
    const [sent] = await decide(request, "accept", "See you Saturday!");
    expect(sent).toMatchObject({ first_name: "Decide", guardian_email: null, department: expect.any(String) });
    expect(sent!.email).toMatch(/^decide\./);
    expect(await errorOf(decide(request, "decline"))).toMatch(/validation: a decision was already sent/);

    const [d] = await decision(request);
    expect(d).toMatchObject({ outcome: "accept", note: "See you Saturday!", submitted: 2, needed: 2 });
  });

  it("lock the scorecards and mark the request handled", async () => {
    const request = await newRequest("Locked");
    await save(request, "Maya", allScored(3), "yes", true);
    await save(request, "Jordan", allScored(3), "yes", true);
    await decide(request, "waitlist");
    expect(await errorOf(save(request, "Maya", allScored(1), "no", true))).toMatch(/validation: a decision has been sent, so scorecards are locked/);
    const [card] = await cards(request);
    expect(await errorOf(db((tx) => tx`select hub.admin_delete_scorecard(${session}, ${card!.id})`))).toMatch(/validation: a decision has been sent, so scorecards are locked/);
    const [r] = await admin()<{ handled_at: Date | null }[]>`select handled_at from hub.open_requests where id = ${request}`;
    expect(r!.handled_at).not.toBeNull();
  });

  it("give the guardian's address for an applicant under 18", async () => {
    const request = await newRequest("Young", s.tracks.tutoring, `guardian.${uid()}@example.test`);
    await save(request, "Maya", allScored(3), "yes", true);
    await save(request, "Jordan", allScored(3), "yes", true);
    const [sent] = await decide(request, "decline");
    expect(sent!.guardian_email).toMatch(/^guardian\./);
  });
});

describe("the request list", () => {
  it("shows each request's progress and decision", async () => {
    const request = await newRequest("Progress");
    await save(request, "Maya", allScored(3), "yes", true);
    const rows = await db((tx) => tx<{ request_id: string; submitted: number; needed: number; outcome: string | null }[]>`
      select * from hub.admin_request_progress(${session})`);
    expect(rows.find((r) => r.request_id === request)).toEqual({ request_id: request, submitted: 1, needed: 2, outcome: null });
  });
});

describe("safety", () => {
  it("refuses everything without an admin session", async () => {
    const request = await newRequest("Nosession");
    const wrong = `not-a-session-${uid()}`;
    for (const q of [
      () => db((tx) => tx`select * from hub.admin_request_rubric(${wrong}, ${request})`),
      () => db((tx) => tx`select * from hub.admin_request_kit(${wrong}, ${request})`),
      () => db((tx) => tx`select * from hub.admin_list_scorecards(${wrong}, ${request})`),
      () => save(request, "Maya", allScored(3), "yes", true, wrong),
      () => db((tx) => tx`select * from hub.admin_get_decision(${wrong}, ${request})`),
      () => db((tx) => tx`select * from hub.admin_decide(${wrong}, ${request}, 'accept', '')`),
      () => db((tx) => tx`select * from hub.admin_request_progress(${wrong})`),
    ]) {
      expect(await errorOf(q())).toMatch(/not_authorized/);
    }
  });

  it("deletes a request's scorecards and decision with it", async () => {
    const request = await newRequest("Gone");
    await save(request, "Maya", allScored(3), "yes", true);
    await save(request, "Jordan", allScored(3), "yes", true);
    await decide(request, "accept");
    await db((tx) => tx`select hub.admin_delete_request(${session}, ${request})`);
    const [left] = await admin()<{ cards: number; scores: number; decisions: number }[]>`
      select (select count(*)::int from hub.open_scorecards where request_id = ${request}) as cards,
             (select count(*)::int from hub.open_criterion_scores x join hub.open_scorecards c on c.id = x.scorecard_id where c.request_id = ${request}) as scores,
             (select count(*)::int from hub.open_decisions where request_id = ${request}) as decisions`;
    expect(left).toEqual({ cards: 0, scores: 0, decisions: 0 });
  });
});
