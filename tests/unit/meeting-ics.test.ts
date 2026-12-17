import { describe, expect, it } from "vitest";
import { meetingIcs } from "@/lib/meetings/ics";

const base = { uid: "1b1f6c1e-0000-4000-8000-000000000001", title: "Robotics weekly", url: "https://hub.example/m/robotics-weekly-k7f3q", now: new Date("2026-12-17T03:00:00Z") };

describe("a meeting's calendar file", () => {
  it("is one event at the meeting's time, an hour long, with the link as its place and in its notes", () => {
    const ics = meetingIcs({ ...base, startsAt: new Date("2026-12-20T22:00:00Z"), agenda: null });
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics).toContain("\r\nDTSTART:20261220T220000Z\r\n");
    expect(ics).toContain("\r\nDTEND:20261220T230000Z\r\n");
    expect(ics).toContain("\r\nDTSTAMP:20261217T030000Z\r\n");
    expect(ics).toContain("\r\nSUMMARY:Robotics weekly\r\n");
    expect(ics).toContain("\r\nLOCATION:https://hub.example/m/robotics-weekly-k7f3q\r\n");
    expect(ics).toContain("\r\nURL:https://hub.example/m/robotics-weekly-k7f3q\r\n");
    expect(ics).toContain("UID:1b1f6c1e-0000-4000-8000-000000000001@sprout2stem");
  });

  it("escapes commas, semicolons, backslashes and new lines, and folds long lines at 75 bytes", () => {
    const ics = meetingIcs({ ...base, title: "Plan; build, test\\ship", startsAt: new Date("2026-12-20T22:00:00Z"), agenda: "1. Robots\n2. Snacks, " + "x".repeat(120) });
    expect(ics).toContain("SUMMARY:Plan\\; build\\, test\\\\ship");
    expect(ics).toMatch(/DESCRIPTION:1\. Robots\\n2\. Snacks\\, x+/);
    for (const line of ics.split("\r\n")) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
  });

  it("without a time, is an all-day reminder for the day the file is made", () => {
    const ics = meetingIcs({ ...base, startsAt: null, agenda: null });
    expect(ics).toContain("\r\nDTSTART;VALUE=DATE:20261217\r\n");
    expect(ics).not.toContain("DTEND:");
  });
});
