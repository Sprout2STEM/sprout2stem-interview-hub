// "Create slots" works day by day, so a date range never turns into one overnight block.
import { describe, expect, it } from "vitest";
import { daysBetween } from "../../src/lib/staff/schedule-days";

describe("days between", () => {
  it("lists every day in the range, inclusive, across month ends", () => {
    expect(daysBetween("2026-12-30", "2027-01-02")).toEqual(["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
    expect(daysBetween("2026-12-07", "2026-12-07")).toEqual(["2026-12-07"]);
  });

  it("refuses a backwards range, or one longer than 31 days", () => {
    expect(daysBetween("2026-12-08", "2026-12-07")).toBeNull();
    expect(daysBetween("2026-12-01", "2027-01-31")).toBeNull();
    expect(daysBetween("2026-12-01", "2026-12-31")).toHaveLength(31);
  });
});
