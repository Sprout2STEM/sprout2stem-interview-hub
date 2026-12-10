// Starting a meeting now (no slot), and recording only with the applicant's consent.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, as, closeAll, errorOf } from "../helpers/db";
import { buildScenario, type Scenario } from "../helpers/fixtures";

let s: Scenario;
let meeting: string;
beforeAll(async () => {
  s = await buildScenario();
  await admin()`update hub.cycles set min_interviewers = 1 where id = ${s.cycleA}`;
});
afterAll(async () => closeAll());

const staff = (userId: string) => ({ userId, chapterId: s.chapterA, actorKind: "staff" as const });
const applicant = (userId: string) => ({ userId, chapterId: s.chapterA, actorKind: "applicant" as const });

describe("starting a meeting", () => {
  it("is only for the President and coordinator", async () => {
    const err = await errorOf(as("hub_staff_rt", staff(s.users.interviewer1), (tx) => tx`select hub.start_meeting(${s.apps.app2})`));
    expect(err).toMatch(/not_authorized/);
  });

  it("creates an online interview now, with the starter as the interviewer, and tells the applicant", async () => {
    const [r] = await as("hub_staff_rt", staff(s.users.coordinator), (tx) => tx<{ id: string }[]>`select hub.start_meeting(${s.apps.app2}) as id`);
    meeting = r!.id;
    const [iv] = await admin()<{ mode: string; status: string; starts_soon: boolean; slot_id: string | null }[]>`
      select mode, status, starts_at <= now() + interval '1 minute' as starts_soon, slot_id from hub.interviews where id = ${meeting}`;
    expect(iv).toEqual({ mode: "online", status: "scheduled", starts_soon: true, slot_id: null });
    const panel = await admin()`select staff_member_id, role from hub.interview_assignments where interview_id = ${meeting}`;
    expect(panel).toEqual([{ staff_member_id: s.staff.coordinator, role: "lead" }]);
    const [app] = await admin()<{ stage: string }[]>`select stage from hub.applications where id = ${s.apps.app2}`;
    expect(app!.stage).toBe("interview");
    const notes = await admin()`select 1 from hub.notifications where user_id = ${s.users.applicant2} and kind = 'interview.meeting'`;
    expect(notes).toHaveLength(1);
  });

  it("reopens the same meeting instead of creating a second one", async () => {
    const [again] = await as("hub_staff_rt", staff(s.users.coordinator), (tx) => tx<{ id: string }[]>`select hub.start_meeting(${s.apps.app2}) as id`);
    expect(again!.id).toBe(meeting);
  });
});

describe("recording", () => {
  it("can't start until the applicant agrees, and only the interview's staff can start it", async () => {
    await as("hub_staff_rt", staff(s.users.coordinator), (tx) => tx`select hub.enter_room(${meeting})`);
    const refused = await errorOf(as("hub_staff_rt", staff(s.users.coordinator), (tx) =>
      tx`select hub.call_send(${meeting}, null, 'state', ${tx.json({ recording: true })})`));
    expect(refused).toMatch(/recording_needs_consent/);

    // Someone else can't agree on the applicant's behalf.
    expect(await errorOf(as("hub_applicant_rt", applicant(s.users.applicant1), (tx) => tx`select hub.consent_to_recording(${meeting})`))).toMatch(/not_found/);
    await as("hub_applicant_rt", applicant(s.users.applicant2), (tx) => tx`select hub.consent_to_recording(${meeting})`);
    const [seen] = await as("hub_staff_rt", staff(s.users.coordinator), (tx) => tx<{ ok: boolean }[]>`select hub.recording_consented(${meeting}) as ok`);
    expect(seen!.ok).toBe(true);

    await as("hub_staff_rt", staff(s.users.coordinator), (tx) => tx`select hub.call_send(${meeting}, null, 'state', ${tx.json({ recording: true })})`);
    const logged = await admin()`select 1 from hub.audit_events where action = 'meeting.recording_started' and target_id = ${meeting}`;
    expect(logged).toHaveLength(1);
  });

  it("never lets the applicant send recording on/off messages", async () => {
    await as("hub_applicant_rt", applicant(s.users.applicant2), (tx) => tx`select hub.enter_room(${meeting})`);
    await as("hub_staff_rt", staff(s.users.coordinator), (tx) => tx`select hub.admit_applicant(${meeting})`);
    const err = await errorOf(as("hub_applicant_rt", applicant(s.users.applicant2), (tx) =>
      tx`select hub.call_send(${meeting}, null, 'state', ${tx.json({ recording: false })})`));
    expect(err).toMatch(/not_authorized/);
    // The admitted applicant does receive the host's recording notice.
    const msgs = await as("hub_applicant_rt", applicant(s.users.applicant2), (tx) => tx<{ kind: string }[]>`select kind from hub.call_fetch(${meeting}, 0)`);
    expect(msgs.map((m) => m.kind)).toContain("state");
  });
});
