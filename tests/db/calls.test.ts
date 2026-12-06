// In-Hub video calls: only the interview's assigned interviewers (while in its waiting room) and the
// applicant (once admitted) may exchange call setup messages; nobody else, and never directly.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, as, closeAll, errorOf } from "../helpers/db";
import { buildScenario, type Scenario } from "../helpers/fixtures";

let s: Scenario;
beforeAll(async () => {
  s = await buildScenario();
  await admin()`insert into hub.guardian_acknowledgments (applicant_user_id, token_hash, notice_version, expires_at, acknowledged_at, acknowledged_name)
                values (${s.users.applicant1}, ${"call-tok-" + s.suffix}, 'test', now() + interval '7 days', now(), 'Guardian Test')`;
});
afterAll(async () => closeAll());

const staff = (userId: string) => ({ userId, chapterId: s.chapterA, actorKind: "staff" as const });
const applicant = (userId: string) => ({ userId, chapterId: s.chapterA, actorKind: "applicant" as const });
const send = (role: "hub_staff_rt" | "hub_applicant_rt", userId: string, kind: string, to: string | null = null, payload: object = {}) =>
  as(role, role === "hub_staff_rt" ? staff(userId) : applicant(userId), (tx) =>
    tx`select hub.call_send(${s.interview1}, ${to}, ${kind}, ${tx.json(payload as never)}) as id`);
const fetchAs = async (role: "hub_staff_rt" | "hub_applicant_rt", userId: string) =>
  as(role, role === "hub_staff_rt" ? staff(userId) : applicant(userId), (tx) =>
    tx<{ from_user: string; kind: string }[]>`select from_user, kind from hub.call_fetch(${s.interview1}, 0)`);

describe("video call membership", () => {
  it("keeps everyone out until they are in the interview room", async () => {
    expect(await errorOf(send("hub_staff_rt", s.users.interviewer1, "join"))).toMatch(/not_authorized/);
    expect(await fetchAs("hub_staff_rt", s.users.interviewer1)).toEqual([]);
  });

  it("lets assigned interviewers in the room talk to each other, but not their own echo", async () => {
    await as("hub_staff_rt", staff(s.users.interviewer1), (tx) => tx`select hub.enter_room(${s.interview1})`);
    await as("hub_staff_rt", staff(s.users.interviewer2), (tx) => tx`select hub.enter_room(${s.interview1})`);
    await send("hub_staff_rt", s.users.interviewer1, "join", null, { label: "Interviewer 1" });
    expect(await fetchAs("hub_staff_rt", s.users.interviewer2)).toEqual([{ from_user: s.users.interviewer1, kind: "join" }]);
    expect(await fetchAs("hub_staff_rt", s.users.interviewer1)).toEqual([]);
  });

  it("keeps out staff who aren't on the panel, including the coordinator and President", async () => {
    for (const user of [s.users.interviewer3, s.users.coordinator, s.users.president]) {
      expect(await errorOf(send("hub_staff_rt", user, "join")), user).toMatch(/not_authorized/);
      expect(await fetchAs("hub_staff_rt", user)).toEqual([]);
    }
  });

  it("keeps the applicant out while waiting, and lets them in once admitted by two interviewers", async () => {
    const [entered] = await as("hub_applicant_rt", applicant(s.users.applicant1), (tx) => tx`select hub.enter_room(${s.interview1}) as status`);
    expect(entered!.status).toBe("waiting");
    expect(await errorOf(send("hub_applicant_rt", s.users.applicant1, "join"))).toMatch(/not_authorized/);
    expect(await fetchAs("hub_applicant_rt", s.users.applicant1)).toEqual([]);

    await as("hub_staff_rt", staff(s.users.interviewer1), (tx) => tx`select hub.admit_applicant(${s.interview1})`);
    await send("hub_applicant_rt", s.users.applicant1, "join");
    const seen = await fetchAs("hub_staff_rt", s.users.interviewer1);
    expect(seen).toContainEqual({ from_user: s.users.applicant1, kind: "join" });
    // Another applicant never gets in.
    expect(await errorOf(send("hub_applicant_rt", s.users.applicant2, "join"))).toMatch(/not_authorized/);
  });

  it("delivers a message addressed to one person only to that person", async () => {
    await send("hub_staff_rt", s.users.interviewer1, "offer", s.users.interviewer2, { type: "offer", sdp: "v=0" });
    expect(await fetchAs("hub_staff_rt", s.users.interviewer2)).toContainEqual({ from_user: s.users.interviewer1, kind: "offer" });
    expect(await fetchAs("hub_applicant_rt", s.users.applicant1)).not.toContainEqual({ from_user: s.users.interviewer1, kind: "offer" });
  });

  it("never allows reading or writing the messages directly", async () => {
    expect(await errorOf(as("hub_staff_rt", staff(s.users.interviewer1), (tx) => tx`select * from hub.call_signals`))).toMatch(/permission denied/);
    expect(await errorOf(as("hub_applicant_rt", applicant(s.users.applicant1), (tx) => tx`select * from hub.call_signals`))).toMatch(/permission denied/);
    expect(await errorOf(as("hub_staff_rt", staff(s.users.interviewer1), (tx) =>
      tx`insert into hub.call_signals (chapter_id, interview_id, from_user, kind) values (${s.chapterA}, ${s.interview1}, ${s.users.interviewer2}, 'join')`))).toMatch(/permission denied/);
  });

  it("deletes setup messages after a day", async () => {
    await admin()`insert into hub.call_signals (chapter_id, interview_id, from_user, kind, created_at)
                  values (${s.chapterA}, ${s.interview1}, ${s.users.interviewer2}, 'join', now() - interval '2 days')`;
    await send("hub_staff_rt", s.users.interviewer1, "join");
    const [old] = await admin()`select count(*)::int as n from hub.call_signals where created_at < now() - interval '1 day'`;
    expect(old!.n).toBe(0);
  });

  it("closes the call to interviewers who leave the room, and for in-person interviews", async () => {
    await as("hub_staff_rt", staff(s.users.interviewer2), (tx) => tx`select hub.leave_room(${s.interview1})`);
    expect(await errorOf(send("hub_staff_rt", s.users.interviewer2, "join"))).toMatch(/not_authorized/);
    await admin()`update hub.interviews set mode = 'in_person' where id = ${s.interview1}`;
    expect(await errorOf(send("hub_staff_rt", s.users.interviewer1, "join"))).toMatch(/not_authorized/);
    expect(await errorOf(send("hub_applicant_rt", s.users.applicant1, "join"))).toMatch(/not_authorized/);
    await admin()`update hub.interviews set mode = 'online' where id = ${s.interview1}`;
  });
});
