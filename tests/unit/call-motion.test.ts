import { describe, expect, it } from "vitest";
import { makeFloat, stepFloat, stepSpringWith } from "@/lib/call/motion";

describe("what moves in a call", () => {
  it("a reaction floats up, sways, fades and is gone after a few seconds", () => {
    const f = makeFloat(100, 500, () => 0.5);
    const seen: { x: number; y: number; alpha: number }[] = [];
    for (let i = 0; i < 400; i++) {
      const p = stepFloat(f, 1 / 60);
      if (!p) break;
      seen.push(p);
    }
    expect(seen.length).toBeGreaterThan(150);
    expect(seen.length).toBeLessThan(200);
    expect(seen.at(-1)!.y).toBeLessThan(500 - 250);
    expect(Math.max(...seen.map((p) => p.x))).toBeGreaterThan(105);
    expect(Math.min(...seen.map((p) => p.x))).toBeLessThan(95);
    expect(seen.at(-1)!.alpha).toBeLessThan(0.1);
  });

  it("the speaking ring's spring settles on the voice's level, and stays steady when frames are slow", () => {
    let smooth = { x: 0, v: 0 };
    for (let i = 0; i < 120; i++) smooth = stepSpringWith(smooth, 1, 1 / 60, 170, 0.62);
    expect(smooth.x).toBeCloseTo(1, 2);
    let slow = { x: 0, v: 0 };
    for (let i = 0; i < 20; i++) slow = stepSpringWith(slow, 1, 0.5, 170, 0.62);
    expect(Math.abs(slow.x - 1)).toBeLessThan(0.1);
  });
});
