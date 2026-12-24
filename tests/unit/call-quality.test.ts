import { describe, expect, it } from "vitest";
import { bars, sendBitrate } from "@/lib/call/quality";

describe("call signal strength", () => {
  it("is full when the round trip is quick and nothing is lost", () => {
    expect(bars({ rttMs: 40, lossPct: 0 })).toBe(3);
    expect(bars({ rttMs: 149, lossPct: 1.9 })).toBe(3);
  });

  it("drops a bar at 150 ms or 2% lost, and another at 300 ms or 5% lost", () => {
    expect(bars({ rttMs: 150, lossPct: 0 })).toBe(2);
    expect(bars({ rttMs: 40, lossPct: 2 })).toBe(2);
    expect(bars({ rttMs: 299, lossPct: 4.9 })).toBe(2);
    expect(bars({ rttMs: 300, lossPct: 0 })).toBe(1);
    expect(bars({ rttMs: 40, lossPct: 5 })).toBe(1);
  });

  it("shows nothing until there is something to measure", () => {
    expect(bars({ rttMs: null, lossPct: null })).toBe(0);
    expect(bars({ rttMs: null, lossPct: 0 })).toBe(3);
  });
});

describe("video quality for the number of people", () => {
  it("sends sharper video when it's just two people, and less to each when more share the connection", () => {
    expect(sendBitrate(2)).toBe(2_500_000);
    expect(sendBitrate(1)).toBe(2_500_000);
    expect(sendBitrate(3)).toBe(900_000);
    expect(sendBitrate(4)).toBe(900_000);
  });
});
