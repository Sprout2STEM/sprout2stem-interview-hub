import { describe, expect, it } from "vitest";
import { groupByDay, partOfDay } from "@/lib/booking/day-parts";

const NY = "America/New_York";
// December: New York is UTC-5.
const ny = (day: number, hh: number, mm = 0) => new Date(Date.UTC(2026, 11, day, hh + 5, mm));
const slot = (id: string, at: Date) => ({ id, start: at.toISOString() });

describe("parts of the day, in the chapter's time zone", () => {
  it("splits at noon and at 5 PM", () => {
    expect(partOfDay(ny(13, 11, 30), NY)).toBe("morning");
    expect(partOfDay(ny(13, 12), NY)).toBe("afternoon");
    expect(partOfDay(ny(13, 16, 30), NY)).toBe("afternoon");
    expect(partOfDay(ny(13, 17), NY)).toBe("evening");
    expect(partOfDay(ny(13, 0, 30), NY)).toBe("morning");
  });

  it("groups by the chapter's date, even when that is already tomorrow in UTC", () => {
    const late = slot("late", ny(13, 23, 30)); // 04:30 UTC on the 14th
    const next = slot("next", ny(14, 10));
    const days = groupByDay([late, next], NY);
    expect(days.map((d) => d.key)).toEqual(["2026-12-13", "2026-12-14"]);
    expect(days[0]!.slots).toEqual([late]);
  });

  it("orders the parts morning, afternoon, evening and leaves out empty ones", () => {
    const days = groupByDay([slot("a", ny(13, 10)), slot("b", ny(13, 18)), slot("c", ny(13, 18, 30)), slot("d", ny(13, 11))], NY);
    expect(days).toHaveLength(1);
    expect(days[0]!.parts.map((p) => [p.part, p.slots.map((s) => s.id)])).toEqual([
      ["morning", ["a", "d"]],
      ["evening", ["b", "c"]],
    ]);
  });
});
