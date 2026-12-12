import { describe, expect, it } from "vitest";
import { dayKey, formatSlot, formatSlotShort, formatSlotTime, googleCalendarUrl } from "@/lib/booking/time";

const NY = "America/New_York";
// 4:00–4:30 PM in New York on Monday, December 15, 2026 (UTC−5).
const start = new Date("2026-12-15T21:00:00Z");
const end = new Date("2026-12-15T21:30:00Z");

describe("booking times", () => {
  it("reads naturally in the chapter's time zone", () => {
    expect(formatSlot(start, end, NY)).toBe("Tuesday, December 15, 2026, 4:00–4:30 PM");
    expect(formatSlotTime(start, NY)).toBe("4:00 PM");
  });

  it("groups by the chapter's calendar day, not UTC's", () => {
    // 8:30 PM in New York is already the next day in UTC.
    expect(dayKey(new Date("2026-12-16T01:30:00Z"), NY)).toBe("2026-12-15");
  });

  it("makes an Add to Google Calendar link in UTC", () => {
    const url = new URL(googleCalendarUrl({ title: "Sprout2STEM interview", start, end, details: "Join: https://example.test/call/x" }));
    expect(url.hostname).toBe("calendar.google.com");
    expect(url.searchParams.get("action")).toBe("TEMPLATE");
    expect(url.searchParams.get("dates")).toBe("20261215T210000Z/20261215T213000Z");
    expect(url.searchParams.get("text")).toBe("Sprout2STEM interview");
  });
});

describe("the short interview time on the request list", () => {
  it("leaves out the year", () => {
    expect(formatSlotShort(new Date("2026-12-15T21:00:00Z"), "America/New_York")).toBe("Tuesday, December 15, 4:00 PM");
  });
});
