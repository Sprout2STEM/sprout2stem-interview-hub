import { describe, expect, it } from "vitest";
import { addTimesMessage } from "@/lib/booking/add-times-message";

const NY = "America/New_York";
const DAY = "Wednesday, January 20, 2027";
// 4:00 PM in New York on January 20, 2027 is 21:00 UTC.
const at = (h: number, m = 0) => new Date(Date.UTC(2027, 0, 20, h + 5, m));
const slot = (h: number, m: number, h2: number, m2: number) => ({ starts_at: at(h, m), ends_at: at(h2, m2) });
const base = { added: 0, past: 0, overlapped: 0, clashes: [], day: DAY, tz: NY };

describe("the Add times message", () => {
  it("says how many were added", () => {
    expect(addTimesMessage({ ...base, added: 4 })).toEqual({ error: null, done: `Added 4 times on ${DAY}.` });
    expect(addTimesMessage({ ...base, added: 1 })).toEqual({ error: null, done: `Added 1 time on ${DAY}.` });
  });

  it("names the times a new one overlaps when nothing could be added", () => {
    expect(addTimesMessage({ ...base, overlapped: 1, clashes: [slot(16, 0, 16, 30)] })).toEqual({
      error: `That time overlaps an interview time you've already added: 4:00–4:30 PM on ${DAY}. Choose a time that doesn't overlap, or remove the existing one first.`,
    });
    expect(addTimesMessage({ ...base, overlapped: 4, clashes: [slot(16, 0, 16, 30), slot(16, 30, 17, 0)] })).toEqual({
      error: `Those times overlap interview times you've already added: 4:00–4:30 PM and 4:30–5:00 PM on ${DAY}. Choose times that don't overlap, or remove the existing ones first.`,
    });
  });

  it("lists at most four overlapping times", () => {
    const clashes = [slot(9, 0, 9, 30), slot(9, 30, 10, 0), slot(10, 0, 10, 30), slot(10, 30, 11, 0), slot(11, 0, 11, 30), slot(11, 30, 12, 0)];
    expect(addTimesMessage({ ...base, overlapped: 6, clashes }).error).toContain(
      "9:00–9:30 AM, 9:30–10:00 AM, 10:00–10:30 AM, 10:30–11:00 AM and 2 more on",
    );
    expect(addTimesMessage({ ...base, overlapped: 1, clashes: [slot(11, 30, 12, 30)] }).error).toContain("11:30 AM–12:30 PM on");
  });

  it("explains skipped times next to the ones that were added", () => {
    expect(addTimesMessage({ ...base, added: 2, overlapped: 2, clashes: [slot(17, 30, 18, 0)] })).toEqual({
      error: null,
      done: `Added 2 times on ${DAY}. Skipped 2 that overlap 5:30–6:00 PM, which you'd already added.`,
    });
    expect(addTimesMessage({ ...base, added: 1, overlapped: 1, clashes: [slot(16, 0, 16, 30), slot(16, 30, 17, 0)] })).toEqual({
      error: null,
      done: `Added 1 time on ${DAY}. Skipped 1 that overlaps 4:00–4:30 PM and 4:30–5:00 PM, which you'd already added.`,
    });
    expect(addTimesMessage({ ...base, added: 3, past: 1 })).toEqual({
      error: null,
      done: `Added 3 times on ${DAY}. Skipped 1 that has already passed.`,
    });
  });

  it("says when every time has already passed", () => {
    expect(addTimesMessage({ ...base, past: 1 })).toEqual({ error: "That time has already passed. Choose a later time." });
    expect(addTimesMessage({ ...base, past: 2 })).toEqual({ error: "Those times have already passed. Choose a later day or time." });
  });

  it("explains a mix of passed and overlapping times", () => {
    expect(addTimesMessage({ ...base, past: 1, overlapped: 2, clashes: [slot(16, 0, 16, 30), slot(16, 30, 17, 0)] })).toEqual({
      error: "No times added. Skipped 1 that has already passed and 2 that overlap 4:00–4:30 PM and 4:30–5:00 PM, which you'd already added.",
    });
  });

  it("says when the range is too short for one interview", () => {
    expect(addTimesMessage(base)).toEqual({ error: "No times added. The time range is shorter than one interview." });
  });
});
