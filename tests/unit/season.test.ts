import { describe, expect, it } from "vitest";
import { season } from "@/lib/season";

const NY = "America/New_York";

describe("the season on the home panel", () => {
  it("follows the months in the chapter's time zone", () => {
    expect(season(new Date("2026-12-12T17:00:00Z"), NY)).toBe("winter");
    expect(season(new Date("2027-02-14T17:00:00Z"), NY)).toBe("winter");
    expect(season(new Date("2027-04-10T16:00:00Z"), NY)).toBe("spring");
    expect(season(new Date("2027-07-04T16:00:00Z"), NY)).toBe("summer");
    expect(season(new Date("2027-10-20T16:00:00Z"), NY)).toBe("autumn");
  });

  it("turns over at midnight in New York, not UTC", () => {
    // 11:30 PM on February 28 in New York is already March 1 in UTC.
    expect(season(new Date("2027-03-01T04:30:00Z"), NY)).toBe("winter");
    expect(season(new Date("2027-03-01T05:30:00Z"), NY)).toBe("spring");
  });
});
