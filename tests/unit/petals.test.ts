import { describe, expect, it } from "vitest";
import { spawnPetals, stepPetals, type Petal } from "@/lib/petals";

/** A small seeded random source, so each run throws the same petals. */
function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FLOOR = 900;
function run(petals: Petal[], seconds: number, onStep?: (t: number) => void) {
  let t = 0;
  while (t < seconds) {
    t += 1 / 60;
    stepPetals(petals, 1 / 60, FLOOR, t);
    onStep?.(t);
  }
}

describe("petal physics", () => {
  it("bursts upward first, then everything comes down and comes to rest on the floor", () => {
    const petals = spawnPetals(40, { x: 600, y: 500 }, seeded(7));
    let highest = Infinity;
    run(petals, 0.4, () => (highest = Math.min(highest, ...petals.map((p) => p.y))));
    expect(highest).toBeLessThan(500 - 80);
    run(petals, 4);
    for (const p of petals) {
      expect(p.resting).toBe(true);
      expect(p.y).toBe(FLOOR);
    }
  });

  it("never falls through the floor, and each bounce is lower than the last", () => {
    const [p] = spawnPetals(1, { x: 300, y: FLOOR - 400 }, seeded(3));
    Object.assign(p!, { vx: 0, vy: 0 });
    // Each rebound: from a landing (falling turns to rising) to the top of the hop (rising turns to falling).
    const peaks: number[] = [];
    let prev = 0;
    let top = Infinity;
    let landed = false;
    run([p!], 6, () => {
      expect(p!.y).toBeLessThanOrEqual(FLOOR);
      if (prev > 0 && p!.vy < 0) { landed = true; top = p!.y; }
      top = Math.min(top, p!.y);
      if (landed && prev < 0 && p!.vy >= 0) { peaks.push(FLOOR - top); landed = false; }
      prev = p!.vy;
    });
    expect(peaks.length).toBeGreaterThanOrEqual(1);
    expect(peaks[0]!).toBeGreaterThan(0);
    expect(peaks[0]!).toBeLessThan(400 * 0.5);
    for (let i = 1; i < peaks.length; i++) expect(peaks[i]!).toBeLessThan(peaks[i - 1]!);
    expect(p!.resting).toBe(true);
  });

  it("sways side to side as it falls, and turns as it goes", () => {
    const [p] = spawnPetals(1, { x: 300, y: 0 }, seeded(11));
    Object.assign(p!, { vx: 0, vy: 0 });
    const xs: number[] = [];
    const angle = p!.angle;
    run([p!], 1.2, () => xs.push(p!.x));
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(8);
    expect(p!.angle).not.toBe(angle);
  });

  it("stays sane when a frame arrives very late", () => {
    const petals = spawnPetals(20, { x: 200, y: 200 }, seeded(5));
    stepPetals(petals, 5, FLOOR, 5);
    for (const p of petals) {
      expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
      expect(p.y).toBeLessThanOrEqual(FLOOR);
    }
  });
});
