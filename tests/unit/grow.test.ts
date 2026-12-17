import { describe, expect, it } from "vitest";
import { GROW_FRAMES, STRIP, beatAt, cover, growthAt, loadOrder, nearestLoaded } from "@/lib/grow";

describe("watch it grow", () => {
  it("holds still a moment at each end of the scroll, and grows in between", () => {
    expect(growthAt(0)).toBe(0);
    expect(growthAt(0.02)).toBe(0);
    expect(growthAt(0.45)).toBeCloseTo(0.5, 2);
    expect(growthAt(0.88)).toBe(1);
    expect(growthAt(1)).toBe(1);
    expect(growthAt(-1)).toBe(0);
  });

  it("names the chapter for each stage of growth, in the order a plant grows", () => {
    expect(beatAt(0)).toBeNull();
    expect(beatAt(0.1)).toBe("roots");
    expect(beatAt(0.35)).toBe("stem");
    expect(beatAt(0.6)).toBe("leaves");
    expect(beatAt(0.9)).toBe("bloom");
    expect(beatAt(1)).toBe("bloom");
  });

  it("fetches every 8th frame first, then fills in, each frame once", () => {
    const order = loadOrder();
    expect(order).toHaveLength(GROW_FRAMES);
    expect(new Set(order).size).toBe(GROW_FRAMES);
    expect(order.slice(0, 3)).toEqual([0, GROW_FRAMES - 1, 8]);
    // 0 and the last, then 8, 16 … 88: thirteen frames before any finer ones.
    const coarse = order.slice(0, 13);
    expect(coarse.every((i) => i % 8 === 0 || i === GROW_FRAMES - 1)).toBe(true);
    expect(order[13]! % 8).not.toBe(0);
  });

  it("draws the nearest frame that has arrived", () => {
    const loaded = Array.from({ length: 10 }, (_, i) => i === 0 || i === 8);
    expect(nearestLoaded(3, loaded)).toBe(0);
    expect(nearestLoaded(5, loaded)).toBe(8);
    expect(nearestLoaded(4, loaded)).toBe(0); // a tie goes to the earlier one
    expect(nearestLoaded(4, Array(10).fill(false))).toBe(-1);
  });

  it("covers the screen with the picture like object-fit: cover, keeping its anchor point in place", () => {
    // A 16:9 picture on a 4:3 box: as tall as the box, its 56% point on the box's 56% point.
    const r = cover(800, 600, 1600, 900, 0.56, 0.5);
    expect(r.h).toBe(600);
    expect(r.w).toBeCloseTo(1066.67, 1);
    expect(r.x).toBeCloseTo((800 - 1066.67) * 0.56, 1);
    expect(r.y).toBe(0);
  });

  it("cuts the plant's strip on whole pixels at both frame sizes", () => {
    for (const width of [1600, 2560]) {
      expect(Number.isInteger(STRIP.x * width)).toBe(true);
      expect(Number.isInteger(STRIP.w * width)).toBe(true);
    }
    expect(STRIP.x + STRIP.w).toBeLessThan(1);
  });
});
