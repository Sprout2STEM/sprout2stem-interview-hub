import { describe, expect, it } from "vitest";
import { JOIN_CLOSES_AFTER_MS, joinIsOver } from "@/lib/call/window";

describe("when joining closes", () => {
  const end = new Date("2026-12-14T21:30:00Z");
  it("stays open until 10 minutes after the end, then closes", () => {
    expect(JOIN_CLOSES_AFTER_MS).toBe(10 * 60 * 1000);
    expect(joinIsOver(end, end.getTime() + 9 * 60_000)).toBe(false);
    expect(joinIsOver(end, end.getTime() + 10 * 60_000 + 1)).toBe(true);
  });
  it("never closes a call with no booked time", () => {
    expect(joinIsOver(null, Date.now() + 10 ** 12)).toBe(false);
  });
});
