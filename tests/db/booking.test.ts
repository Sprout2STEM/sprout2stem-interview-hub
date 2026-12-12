// Interview booking (migration 0016): times, bookings, the call's start time and reminders.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, as, closeAll, errorOf, type Tx } from "../helpers/db";
import { buildScenario, type Scenario } from "../helpers/fixtures";

let s: Scenario;
let session: string;
let day = 7; // each test adds times on its own day, a week or more ahead
const ctx = () => ({ userId: null, chapterId: s.chapterA, actorKind: "applicant" as const });
const db = <T extends object>(fn: (tx: Tx) => Promise<T[]>) => as("hub_applicant_rt", ctx(), fn);
const jobs = <T extends object>(fn: (tx: Tx) => Promise<T[]>) => as("hub_jobs_rt", { userId: null, chapterId: s.chapterA, actorKind: "system" }, fn);
const uid = () => randomUUID();

async function newRequest(first: string): Promise<{ id: string; hash: string }> {
  const [row] = await db((tx) => tx<{ id: string }[]>`
    select id from hub.submit_open_request(${s.tracks.tutoring}, ${first}, 'Testperson', ${`${first.toLowerCase()}.${uid()}@example.test`}, '10', null,
      '18_plus', null, 'Evenings', ${tx.json({ [s.questions.common]: "Yes", [s.questions.tutoring]: "Math" } as never)}, 'test-v1')`);
  const hash = `booking-${uid()}`;
  await db((tx) => tx`select hub.set_booking_hash(${row!.id}, ${hash})`);
  return { id: row!.id, hash };
}

async function addTimes(from = "16:00", to = "18:00", minutes = 30, onDay = day++) {
  const [row] = await db((tx) => tx<{ added: number; skipped: number }[]>`
    select * from hub.admin_add_slots(${session}, current_date + ${onDay}::int, ${from}::time, ${to}::time, ${minutes})`);
  return { ...row!, day: onDay };
}

const freeSlots = (r: { id: string; hash: string }) =>
  db((tx) => tx<{ id: string; starts_at: Date }[]>`select * from hub.booking_free_slots(${r.id}, ${r.hash})`);
const book = (r: { id: string; hash: string }, slot: string) =>
  db((tx) => tx<{ call_id: string; starts_at: Date; changed: boolean }[]>`select * from hub.book_slot(${r.id}, ${r.hash}, ${slot}, ${uid()}, ${`invite-${uid()}`})`);
const info = (r: { id: string; hash: string }) =>
  db((tx) => tx<{ first_name: string; slot_id: string | null; starts_at: Date | null; call_id: string | null }[]>`select * from hub.booking_info(${r.id}, ${r.hash})`);

/** A booked slot starting soon, inserted directly (the booking functions refuse times this close). */
async function bookedSoon(r: { id: string }, minutesFromNow: number): Promise<string> {
  const [slot] = await admin()<{ id: string }[]>`
    insert into hub.booking_slots (chapter_id, starts_at, ends_at, request_id, booked_at)
    values (${s.chapterA}, now() + make_interval(mins => ${minutesFromNow}), now() + make_interval(mins => ${minutesFromNow + 30}), ${r.id}, now())
    returning id`;
  return slot!.id;
}

beforeAll(async () => {
  s = await buildScenario();
  session = `session-${uid()}`;
  await admin()`insert into hub_auth.admin_sessions (token_hash, expires_at) values (${session}, now() + interval '1 hour')`;
});
afterAll(async () => closeAll());

describe("interview times", () => {
  it("adding a block makes one slot per length, in the chapter's time zone, and skips overlaps", async () => {
    const first = await addTimes("16:00", "18:00", 30);
    expect(first).toMatchObject({ added: 4, skipped: 0 });
    const again = await addTimes("15:30", "16:30", 30, first.day);
    expect(again).toMatchObject({ added: 1, skipped: 1 });
    const times = await admin()<{ t: string }[]>`
      select to_char(starts_at at time zone 'America/New_York', 'HH24:MI') as t from hub.booking_slots
      where chapter_id = ${s.chapterA} and (starts_at at time zone 'America/New_York')::date = current_date + ${first.day}::int order by starts_at`;
    expect(times.map((x) => x.t)).toEqual(["15:30", "16:00", "16:30", "17:00", "17:30"]);
  });

  it("refuses a bad length or an end before the start, and needs the admin session", async () => {
    expect(await errorOf(db((tx) => tx`select * from hub.admin_add_slots(${session}, current_date + 30, '16:00', '17:00', 25)`))).toMatch(/validation/);
    expect(await errorOf(db((tx) => tx`select * from hub.admin_add_slots(${session}, current_date + 30, '17:00', '16:00', 30)`))).toMatch(/validation/);
    expect(await errorOf(db((tx) => tx`select * from hub.admin_add_slots('nope', current_date + 30, '16:00', '17:00', 30)`))).toMatch(/not_authorized/);
  });
});

describe("booking", () => {
  it("only the right booking key works, and an applicant never sees who booked what", async () => {
    const r = await newRequest("Ari");
    await addTimes();
    expect(await errorOf(freeSlots({ id: r.id, hash: "wrong" }))).toMatch(/not_authorized/);
    expect(await errorOf(info({ id: r.id, hash: "wrong" }))).toMatch(/not_authorized/);
    const slots = await freeSlots(r);
    expect(slots.length).toBeGreaterThan(0);
    expect(Object.keys(slots[0]!).sort()).toEqual(["ends_at", "id", "starts_at"]);
  });

  it("the booking key can be set once, only for a new request", async () => {
    const r = await newRequest("Bo");
    expect(await errorOf(db((tx) => tx`select hub.set_booking_hash(${r.id}, 'another')`))).toMatch(/not_authorized/);
    expect((await info(r))[0]!.first_name).toBe("Bo");
  });

  it("two applicants can't book the same time", async () => {
    await addTimes("10:00", "10:30", 30);
    const [a, b] = [await newRequest("Cy"), await newRequest("Di")];
    const slot = (await freeSlots(a)).at(-1)!.id;
    const results = await Promise.allSettled([book(a, slot), book(b, slot)]);
    expect(results.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    const lost = results.find((x) => x.status === "rejected") as PromiseRejectedResult;
    expect(String(lost.reason)).toMatch(/taken/);
  });

  it("booking sets the call's time; changing moves it on the same call; cancelling frees the time and ends the call", async () => {
    const r = await newRequest("Eve");
    await addTimes("12:00", "13:00", 30);
    const [one, two] = (await freeSlots(r)).slice(-2);
    const [first] = await book(r, one!.id);
    const [call] = await admin()<{ starts_at: Date; status: string }[]>`select starts_at, status from hub.open_calls where id = ${first!.call_id}`;
    expect(call!.starts_at.toISOString()).toBe(new Date(one!.starts_at).toISOString());
    expect((await info(r))[0]!.slot_id).toBe(one!.id);

    const [moved] = await book(r, two!.id);
    expect(moved!.call_id).toBe(first!.call_id);
    expect(moved!.changed).toBe(true);
    expect((await freeSlots(r)).map((x) => x.id)).toContain(one!.id);

    await db((tx) => tx`select hub.cancel_booking(${r.id}, ${r.hash})`);
    expect((await freeSlots(r)).map((x) => x.id)).toContain(two!.id);
    const [ended] = await admin()<{ status: string }[]>`select status from hub.open_calls where id = ${first!.call_id}`;
    expect(ended!.status).toBe("ended");
    expect((await info(r))[0]!.slot_id).toBeNull();
  });

  it("every free time shows until it starts, however soon or far off (owner's decision)", async () => {
    const r = await newRequest("Fin");
    const [soon] = await admin()<{ id: string }[]>`
      insert into hub.booking_slots (chapter_id, starts_at, ends_at)
      values (${s.chapterA}, now() + interval '20 minutes', now() + interval '50 minutes') returning id`;
    const [far] = await admin()<{ id: string }[]>`
      insert into hub.booking_slots (chapter_id, starts_at, ends_at)
      values (${s.chapterA}, now() + interval '60 days', now() + interval '60 days 30 minutes') returning id`;
    const [started] = await admin()<{ id: string }[]>`
      insert into hub.booking_slots (chapter_id, starts_at, ends_at)
      values (${s.chapterA}, now() - interval '5 minutes', now() + interval '25 minutes') returning id`;
    const shown = (await freeSlots(r)).map((x) => x.id);
    expect(shown).toContain(soon!.id);
    expect(shown).toContain(far!.id);
    expect(shown).not.toContain(started!.id);
    expect(await errorOf(book(r, started!.id))).toMatch(/too_late/);
  });

  it("an interview can be booked, changed and cancelled right up until it starts, not after", async () => {
    const r = await newRequest("Gil");
    const [soon] = await admin()<{ id: string }[]>`
      insert into hub.booking_slots (chapter_id, starts_at, ends_at)
      values (${s.chapterA}, now() + interval '15 minutes', now() + interval '45 minutes') returning id`;
    await book(r, soon!.id);
    await db((tx) => tx`select hub.cancel_booking(${r.id}, ${r.hash})`);
    expect((await info(r))[0]!.slot_id).toBeNull();

    const late = await newRequest("Hap");
    const startedSlot = await bookedSoon(late, -5);
    expect(await errorOf(db((tx) => tx`select hub.cancel_booking(${late.id}, ${late.hash})`))).toMatch(/too_late/);
    expect(startedSlot).toBeTruthy();
  });

  it("the call link refuses Ask to join until 10 minutes before the start", async () => {
    const r = await newRequest("Hal");
    await addTimes("09:00", "09:30", 30);
    const [b] = await book(r, (await freeSlots(r)).at(-1)!.id);
    await admin()`update hub.open_calls set invite_hash = 'invite-hal' where id = ${b!.call_id}`;
    const ask = () => db((tx) => tx`select * from hub.applicant_ask_to_join(${b!.call_id}, 'invite-hal', ${`secret-${uid()}`})`);
    expect(await errorOf(ask())).toMatch(/too_early/);
    const [inviteInfo] = await db((tx) => tx<{ starts_at: Date; timezone: string }[]>`select * from hub.call_invite_info(${b!.call_id}, 'invite-hal')`);
    expect(inviteInfo!.timezone).toBe("America/New_York");
    await admin()`update hub.open_calls set starts_at = now() + interval '5 minutes' where id = ${b!.call_id}`;
    expect(await ask()).toHaveLength(1);
  });
});

describe("team", () => {
  it("lists bookings by name, removes only free times, and cancels a booking", async () => {
    const r = await newRequest("Ivy");
    await addTimes("11:00", "12:00", 30);
    const [mine, free] = (await freeSlots(r)).slice(-2);
    await book(r, mine!.id);
    const list = await db((tx) => tx<{ id: string; applicant_name: string | null }[]>`select * from hub.admin_list_slots(${session})`);
    expect(list.find((x) => x.id === mine!.id)!.applicant_name).toBe("Ivy T.");
    expect(await errorOf(db((tx) => tx`select hub.admin_remove_slot(${session}, ${mine!.id})`))).toMatch(/booked/);
    await db((tx) => tx`select hub.admin_remove_slot(${session}, ${free!.id})`);
    const [cancelled] = await db((tx) => tx<{ email: string }[]>`select * from hub.admin_cancel_booking(${session}, ${mine!.id})`);
    expect(cancelled!.email).toMatch(/^ivy\./);
    expect((await info(r))[0]!.slot_id).toBeNull();
    const [booking] = await db((tx) => tx<{ slot_id: string | null }[]>`select * from hub.admin_request_booking(${session}, ${r.id})`);
    expect(booking!.slot_id).toBeNull();
  });

  it("can set the booking key for an older request", async () => {
    const [row] = await db((tx) => tx<{ id: string }[]>`
      select id from hub.submit_open_request(${s.tracks.tutoring}, 'Old', 'Testperson', ${`old.${uid()}@example.test`}, '10', null,
        '18_plus', null, 'Evenings', ${tx.json({ [s.questions.common]: "Yes", [s.questions.tutoring]: "Math" } as never)}, 'test-v1')`);
    await admin()`update hub.open_requests set created_at = now() - interval '1 day' where id = ${row!.id}`;
    expect(await errorOf(db((tx) => tx`select hub.set_booking_hash(${row!.id}, 'late')`))).toMatch(/not_authorized/);
    const [who] = await db((tx) => tx<{ email: string }[]>`select * from hub.admin_set_booking_hash(${session}, ${row!.id}, 'team-set')`);
    expect(who!.email).toMatch(/^old\./);
    expect((await info({ id: row!.id, hash: "team-set" }))[0]!.first_name).toBe("Old");
  });
});

describe("reminders", () => {
  it("are due once, about an hour before", async () => {
    const r = await newRequest("Jo");
    const slot = await bookedSoon(r, 60);
    const due = await jobs((tx) => tx<{ slot_id: string; email: string }[]>`select * from hub.due_interview_reminders()`);
    expect(due.map((x) => x.slot_id)).toContain(slot);
    await jobs((tx) => tx`select hub.mark_reminded(${slot})`);
    const again = await jobs((tx) => tx<{ slot_id: string }[]>`select * from hub.due_interview_reminders()`);
    expect(again.map((x) => x.slot_id)).not.toContain(slot);
  });
});

describe("garden effects (migration 0019)", () => {
  it("tells the booking page whether the applicant has heard back", async () => {
    const r = await newRequest("Heard");
    const heard = () => db((tx) => tx<{ heard: boolean }[]>`select hub.booking_heard_back(${r.id}, ${r.hash}) as heard`);
    expect(await heard()).toEqual([{ heard: false }]);
    await admin()`insert into hub.open_decisions (request_id, chapter_id, outcome) values (${r.id}, ${s.chapterA}, 'accept')`;
    expect(await heard()).toEqual([{ heard: true }]);
    expect(await errorOf(db((tx) => tx`select hub.booking_heard_back(${r.id}, 'not-the-key')`))).toBeTruthy();
  });

  it("lists the times added in the last half minute", async () => {
    const { day: onDay } = await addTimes("09:00", "10:00", 30);
    const recent = await db((tx) => tx<{ id: string }[]>`select * from hub.admin_recent_slots(${session})`);
    const added = await admin()<{ id: string }[]>`
      select id from hub.booking_slots where (starts_at at time zone 'America/New_York')::date = current_date + ${onDay}::int`;
    expect(recent.map((x) => x.id)).toEqual(expect.arrayContaining(added.map((x) => x.id)));
    await admin()`update hub.booking_slots set created_at = now() - interval '2 minutes' where id = any(${added.map((x) => x.id)})`;
    const later = await db((tx) => tx<{ id: string }[]>`select * from hub.admin_recent_slots(${session})`);
    expect(later.map((x) => x.id)).not.toEqual(expect.arrayContaining(added.map((x) => x.id)));
    expect(await errorOf(db((tx) => tx`select * from hub.admin_recent_slots('not-a-session')`))).toMatch(/not_authorized/);
  });
});
