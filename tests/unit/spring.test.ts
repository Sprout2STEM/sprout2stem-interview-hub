import { describe, expect, it } from "vitest";
import { settled, stepSpring } from "@/lib/spring";

// A damped spring, stepped at the dust's 30 frames a second.
const run = (target: number, seconds: number, from = 0) => {
  let s = { x: from, v: 0 };
  const path: number[] = [];
  for (let t = 0; t < seconds; t += 1 / 30) {
    s = stepSpring(s, target, 1 / 30);
    path.push(s.x);
  }
  return { s, path };
};

describe("the spring behind the tilting cards and the magnetic button", () => {
  it("moves toward its target and settles there", () => {
    const { s } = run(10, 2);
    expect(s.x).toBeCloseTo(10, 2);
    expect(settled(s, 10)).toBe(true);
  });

  it("overshoots a little before settling, like the skill's pop-ins (5 to 10 percent)", () => {
    const { path } = run(10, 2);
    const peak = Math.max(...path);
    expect(peak).toBeGreaterThan(10.3);
    expect(peak).toBeLessThan(11.2);
  });

  it("keeps real time when frames are few and far between (two a second)", () => {
    let s = { x: 0, v: 0 };
    for (let i = 0; i < 4; i++) s = stepSpring(s, 5, 0.5);
    expect(settled(s, 5)).toBe(true);
  });

  it("stays stable when a frame takes much longer than usual", () => {
    let s = { x: 0, v: 0 };
    for (let i = 0; i < 20; i++) s = stepSpring(s, 5, 0.5);
    expect(Number.isFinite(s.x)).toBe(true);
    expect(Math.abs(s.x - 5)).toBeLessThan(0.5);
  });
});
