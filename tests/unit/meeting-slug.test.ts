import { describe, expect, it } from "vitest";
import { isMeetingSlug, meetingSlug, randomSuffix } from "@/lib/meetings/slug";

describe("meeting links", () => {
  it("are the meeting's name in lower case, words joined by dashes, then five random characters", () => {
    expect(meetingSlug("Robotics Weekly!", "k7f3q")).toBe("robotics-weekly-k7f3q");
    expect(meetingSlug("  Science   & Math — planning  ", "ab2cd")).toBe("science-math-planning-ab2cd");
    expect(meetingSlug("Équipe café", "zz9zz")).toBe("equipe-cafe-zz9zz");
  });

  it("fall back to 'meeting' when the name has no letters or digits, and keep long names short", () => {
    expect(meetingSlug("🌱🌱", "aaaaa")).toBe("meeting-aaaaa");
    const long = meetingSlug("a very long meeting name that goes on and on and on forever", "bbbbb");
    expect(long.length).toBeLessThanOrEqual(46);
    expect(long.endsWith("-bbbbb")).toBe(true);
    expect(long).not.toMatch(/--/);
  });

  it("are always the shape the database accepts", () => {
    for (const name of ["Robotics Weekly!", "🌱", "x".repeat(200), "Board: Q4 review"]) {
      expect(isMeetingSlug(meetingSlug(name, randomSuffix()))).toBe(true);
    }
    expect(isMeetingSlug("Not A Slug!")).toBe(false);
    expect(isMeetingSlug("ab")).toBe(false);
  });

  it("get five random characters that are easy to read (no 0, o, 1, l)", () => {
    const s = randomSuffix();
    expect(s).toMatch(/^[a-km-np-z2-9]{5}$/);
    expect(randomSuffix()).not.toBe(s);
  });
});
