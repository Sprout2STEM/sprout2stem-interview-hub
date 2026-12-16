import { describe, expect, it } from "vitest";
import { glide, nearestStop, pendulumAtRest, rubber, springEasing, stepPendulum } from "@/lib/physics/motion";
import { CAP_MAX, capFull, growCap, kick, makeCap, makePiece, PIECE_FOR, shakeCap, spawnCount, stepFlurry, stepPieces, stepThrown, surface, visitorSeason, type Pile } from "@/lib/physics/seasonal";
import { tiltFrom } from "@/lib/tilt";

let seed = 11;
const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

describe("the rail's glide and rubber band", () => {
  it("a thrown glide slows with friction and stops", () => {
    let v = 2000;
    for (let i = 0; i < 120; i++) v = glide(v, 1 / 60);
    expect(v).toBeLessThan(2000 * Math.exp(-3.4));
    expect(v).toBeGreaterThan(0);
  });

  it("settles on the nearest chapter, nudged the way it was going", () => {
    expect(nearestStop(0.1, 4)).toBe(0);
    expect(nearestStop(0.2, 4)).toBeCloseTo(1 / 3, 5);
    expect(nearestStop(0.14, 4, 3000)).toBeCloseTo(1 / 3, 5);
    expect(nearestStop(1.2, 4)).toBe(1);
  });

  it("stretches less and less past the end, never more than its limit", () => {
    expect(rubber(0)).toBe(0);
    expect(rubber(50)).toBeLessThan(50);
    expect(rubber(-50)).toBeCloseTo(-rubber(50), 6);
    expect(rubber(10_000)).toBeLessThan(140);
    expect(rubber(200)).toBeGreaterThan(rubber(100));
  });
});

describe("pendulums (cards hanging from the rail, seed packets)", () => {
  it("lag behind when the pivot speeds up, swing, and settle", () => {
    let p = { angle: 0, speed: 0 };
    for (let i = 0; i < 10; i++) p = stepPendulum(p, 1 / 60, 4000);
    expect(p.angle).toBeLessThan(0); // the pivot pulls right, the card swings back to the left
    let crossed = false;
    for (let i = 0; i < 60 * 12; i++) { p = stepPendulum(p, 1 / 60); if (p.angle > 0.05) crossed = true; }
    expect(crossed).toBe(true);
    expect(pendulumAtRest(p)).toBe(true);
  });

  it("swing the way they're pushed, and never more than a few degrees", () => {
    let p = stepPendulum({ angle: 0, speed: 0 }, 1 / 60, 0, 40);
    expect(p.angle).toBeGreaterThan(0);
    for (let i = 0; i < 30; i++) p = stepPendulum(p, 1 / 60, 0, 200);
    expect(Math.abs(p.angle)).toBeLessThanOrEqual(6);
  });
});

describe("the page slide's spring curve", () => {
  it("starts at 0, goes a little past 1 and ends at 1", () => {
    const curve = springEasing();
    expect(curve.startsWith("linear(0, ")).toBe(true);
    expect(curve.endsWith(", 1)")).toBe(true);
    const values = curve.slice(7, -1).split(", ").map(Number);
    const peak = Math.max(...values);
    expect(peak).toBeGreaterThan(1.03);
    expect(peak).toBeLessThan(1.15);
  });
});

describe("snow on ledges", () => {
  it("builds up to a few pixels between the rounded corners", () => {
    const cap = makeCap(400, 22);
    expect(cap.heights.length).toBe(Math.floor((400 - 44) / 4));
    for (let t = 0; t < 40; t += 0.1) growCap(cap, 0.1, t, rand);
    expect(capFull(cap)).toBe(true);
    expect(Math.max(...cap.heights)).toBeLessThanOrEqual(CAP_MAX);
  });

  it("shakes off in a shower that falls and fades, and rebuilds after a pause", () => {
    const cap = makeCap(200, 20, true);
    let shower = shakeCap(cap, 100, 300, 20, 10, rand);
    expect(shower.length).toBe(cap.heights.length);
    expect(cap.heights.every((h) => h === 0)).toBe(true);
    growCap(cap, 1, 12, rand);
    expect(cap.heights.every((h) => h === 0)).toBe(true); // still pausing
    growCap(cap, 1, 19, rand);
    expect(cap.heights.some((h) => h > 0)).toBe(true);
    for (let i = 0; i < 200; i++) shower = stepFlurry(shower, 1 / 60);
    expect(shower.length).toBe(0);
  });
});

describe("things that drift down as you scroll", () => {
  it("only fall while scrolling, and not too many", () => {
    expect(spawnCount(0, 1, 0, rand)).toBe(0);
    let n = 0;
    for (let i = 0; i < 60; i++) n += spawnCount(1400, 1 / 60, 0, rand);
    expect(n).toBeGreaterThan(5);
    expect(spawnCount(5000, 1, 60, rand)).toBe(0);
  });

  it("flutter down, are blown by the scroll, and pile up at the bottom of the page", () => {
    const pile: Pile = { pieces: [], columns: [] };
    let falling = Array.from({ length: 20 }, () => makePiece("leaf", 800, rand, true));
    const startX = falling.reduce((s, p) => s + p.x, 0) / falling.length;
    let t = 0;
    for (let i = 0; i < 60 * 3; i++) { falling = stepPieces(falling, pile, 1 / 60, { w: 800, floor: 5000, viewH: 900, wind: 80, t }); t += 1 / 60; }
    const meanX = falling.length ? falling.reduce((s, p) => s + p.x, 0) / falling.length : startX + 100;
    expect(meanX).toBeGreaterThan(startX);
    for (let i = 0; i < 60 * 20; i++) { falling = stepPieces(falling, pile, 1 / 60, { w: 800, floor: 5000, viewH: 900, wind: 0, t }); t += 1 / 60; }
    expect(falling.length).toBe(0);
    expect(pile.pieces.length).toBe(20);
    expect(pile.pieces.every((p) => p.resting && p.y >= 0)).toBe(true);
    expect(Math.max(...pile.columns)).toBeGreaterThan(0);
  });

  it("a fast pointer kicks the pile up, and the pieces fall back", () => {
    const pile: Pile = { pieces: [], columns: [] };
    let falling = Array.from({ length: 30 }, () => { const p = makePiece("leaf", 200, rand, true); p.x = 100 + rand() * 20; return p; });
    for (let i = 0; i < 60 * 25; i++) falling = stepPieces(falling, pile, 1 / 60, { w: 200, floor: 800, viewH: 900, wind: 0, t: i / 60 });
    const before = pile.pieces.length;
    expect(kick(pile, { x: 110, y: 790, vx: 900, speed: 400 }, 800, rand)).toHaveLength(0); // too slow
    const thrown = kick(pile, { x: 110, y: 790, vx: 900, speed: 1200 }, 800, rand);
    expect(thrown.length).toBeGreaterThan(5);
    expect(pile.pieces.length).toBe(before - thrown.length);
    expect(surface(pile, 110, 800)).toBeGreaterThan(800 - 30);
    let { flying, falling: down } = stepThrown(thrown, 1 / 60);
    expect(flying.length).toBeGreaterThan(0);
    for (let i = 0; i < 120 && flying.length; i++) ({ flying, falling: down } = { ...stepThrown(flying, 1 / 60), falling: down.concat(stepThrown(flying, 0).falling) });
    expect(flying.length).toBe(0);
  });

  it("are snow in winter, petals in spring, fluff in summer, leaves in autumn, flipped south of the equator", () => {
    expect(PIECE_FOR[visitorSeason(new Date("2026-12-16T12:00:00Z"), "America/New_York")]).toBe("flake");
    expect(visitorSeason(new Date("2026-04-10T12:00:00Z"), "Europe/London")).toBe("spring");
    expect(visitorSeason(new Date("2026-10-10T12:00:00Z"), "America/Chicago")).toBe("autumn");
    expect(visitorSeason(new Date("2026-12-16T12:00:00Z"), "Australia/Sydney")).toBe("summer");
    expect(visitorSeason(new Date("2026-12-16T12:00:00Z"), "UTC", -33.9)).toBe("summer");
    expect(visitorSeason(new Date("2026-07-16T12:00:00Z"), "America/Sao_Paulo")).toBe("winter");
  });
});

describe("tilting the phone", () => {
  it("maps ±30° to ±1 relative to how it was first held, and follows the screen's turn", () => {
    expect(tiltFrom(15, 45, 45)).toEqual({ x: 0.5, y: 0 });
    expect(tiltFrom(-60, 75, 45)).toEqual({ x: -1, y: 1 });
    const turned = tiltFrom(0, 60, 45, 90);
    expect(turned.x).toBeCloseTo(0.5, 5);
    expect(turned.y).toBeCloseTo(0, 5);
  });
});

describe("the bounce curve (seeds dropping into boxes, reference tiles)", () => {
  it("falls to the floor, bounces lower each time, and ends at rest on it", async () => {
    const { bounceEasing } = await import("@/lib/physics/motion");
    const values = bounceEasing().slice(7, -1).split(", ").map(Number);
    expect(values[0]).toBe(0);
    expect(values.at(-1)).toBe(1);
    expect(Math.max(...values)).toBeLessThanOrEqual(1);
    // Find the bounce peaks (local minima of progress after the first landing).
    const firstHit = values.findIndex((v) => v >= 0.97); // the first landing (between samples)
    const peaks: number[] = [];
    for (let i = firstHit + 1; i < values.length - 1; i++) if (values[i]! < values[i - 1]! && values[i]! <= values[i + 1]!) peaks.push(1 - values[i]!);
    expect(peaks.length).toBeGreaterThanOrEqual(2);
    expect(peaks[0]).toBeGreaterThan(0.12);
    expect(peaks[0]).toBeLessThan(0.17);
    expect(peaks[1]!).toBeLessThan(peaks[0]!);
  });
});

describe("call reactions and the scorecard dial", () => {
  it("a reaction floats up, sways, fades and is gone after a few seconds", async () => {
    const { makeFloat, stepFloat } = await import("@/lib/physics/motion");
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

  it("the dial points left for level 1, right for the top level, evenly between", async () => {
    const { needleAngle } = await import("@/lib/physics/motion");
    expect(needleAngle(1, 4)).toBe(-80);
    expect(needleAngle(4, 4)).toBe(80);
    expect(needleAngle(2, 4)).toBeCloseTo(-80 + 160 / 3, 5);
    expect(needleAngle(9, 4)).toBe(80);
  });
});
