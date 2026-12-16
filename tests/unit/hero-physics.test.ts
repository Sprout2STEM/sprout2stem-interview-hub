import { describe, expect, it } from "vitest";
import { GROUND, LEAF, FLOWER, surfaceAt, type SurfaceMap } from "@/lib/physics/surface";
import { landing, makeWeather, meltShape, stepWeather, thunderShake, umbrella, UMBRELLA_RADIUS, type Env } from "@/lib/physics/weather";
import { makeBee, makeFireflies, puff, spawnDew, stepBee, stepDew, stepFireflies, stepPollen, bounds } from "@/lib/physics/garden";
import { arcAlpha, arcPoint, SPOTS, startArc, stepArc } from "@/lib/physics/sky-arc";
import { settled, stepSpringWith } from "@/lib/spring";

// A small made-up surface map, 100 × 100 cells over a 1000 × 1000 px picture: sky above row 30, then
// ground whose depth runs from 0.9 (far, at the horizon) to 0.1 (near, at the bottom), a leaf at depth 0.3
// facing up and tilting right at columns 40–59, rows 50–59, and a flower head at columns 80–89, rows 30–39.
function makeMap(): SurfaceMap {
  const w = 100, h = 100;
  const px = new Uint8Array(w * h * 3);
  const set = (i: number, j: number, depth: number, kind: number, up: number, tilt: number) => {
    const k = (j * w + i) * 3;
    px[k] = depth < 0 ? 255 : Math.round(depth * 254);
    px[k + 1] = (kind << 5) | Math.round(up * 31);
    px[k + 2] = Math.round(128 + tilt * 127);
  };
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      if (j < 30) set(i, j, -1, 0, 0, 0);
      else set(i, j, 0.9 - ((j - 30) / 70) * 0.8, GROUND, 1, 0);
      if (i >= 40 && i < 60 && j >= 50 && j < 60) set(i, j, 0.3, LEAF, 0.9, 0.6);
      if (i >= 80 && i < 90 && j >= 30 && j < 40) set(i, j, 0.3, FLOWER, 0.8, 0);
    }
  return { w, h, px };
}

let seed = 7;
const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const env = (over: Partial<Env> = {}): Env => ({ w: 1000, h: 1000, map: makeMap(), wind: 0, pointer: null, bud: null, daylight: true, rand, ...over });
const run = (f: (dt: number) => void, seconds: number, fps = 60) => { for (let t = 0; t < seconds; t += 1 / fps) f(1 / fps); };

describe("the surface map", () => {
  it("reads what's at a point, and sky or off the picture as nothing", () => {
    const m = makeMap();
    expect(surfaceAt(m, 0.5, 0.1)).toBeNull();
    expect(surfaceAt(m, 1.2, 0.5)).toBeNull();
    const leaf = surfaceAt(m, 0.45, 0.55)!;
    expect(leaf.kind).toBe(LEAF);
    expect(leaf.depth).toBeCloseTo(0.3, 2);
    expect(leaf.up).toBeCloseTo(0.9, 1);
    expect(leaf.tilt).toBeGreaterThan(0.5);
  });
});

describe("rain on the clover", () => {
  it("a drop lands where the ground is at its own depth", () => {
    const e = env();
    // Depth 0.5 is reached by the ground about 35 rows below the horizon.
    let y = 0;
    let at: string = "fall";
    while (at === "fall" && y < 1100) { y += 5; at = landing(e, 200, y, 0.5).at; }
    expect(at).toBe("hit");
    expect(y).toBeGreaterThan(600);
    expect(y).toBeLessThan(700);
  });

  it("a drop farther back than a near leaf is hidden behind it, not splashed on it", () => {
    expect(landing(env(), 450, 550, 0.5).at).toBe("hidden");
    expect(landing(env(), 450, 550, 0.31).at).toBe("hit");
  });

  it("while the flower is a bud, its full-bloom outline doesn't stop drops", () => {
    expect(landing(env(), 885, 385, 0.3).at).toBe("hit");
    expect(landing(env({ bud: { x: 850, y: 350, r: 20 } }), 885, 385, 0.3).at).toBe("fall");
    expect(landing(env({ bud: { x: 850, y: 350, r: 20 } }), 855, 352, 0.3).at).toBe("hit");
  });

  it("splashes, and ripples only on the ground", () => {
    const e = env();
    const wx = makeWeather("rain", 200, e);
    let leafRipples = 0;
    run((dt) => {
      stepWeather(wx, dt, e);
      leafRipples += wx.ripples.filter((r) => r.x >= 400 && r.x < 600 && r.y >= 500 && r.y < 600).length;
    }, 3);
    expect(wx.hits).toBeGreaterThan(100);
    expect(wx.ripples.length).toBeGreaterThan(0);
    expect(leafRipples).toBe(0);
    expect(wx.bits.every((b) => b.life > 0)).toBe(true);
  });

  it("the umbrella pushes rain away near the pointer and leaves far drops alone", () => {
    const p = { x: 500, y: 500 };
    expect(umbrella(560, 500, p, 1000).ax).toBeGreaterThan(0);
    expect(umbrella(440, 500, p, 1000).ax).toBeLessThan(0);
    expect(umbrella(500 + UMBRELLA_RADIUS + 1, 500, p, 1000).ax).toBe(0);
    // Under the umbrella, fewer drops land.
    const count = (pointer: { x: number; y: number } | null) => {
      seed = 7;
      const e = env({ pointer, map: null });
      const wx = makeWeather("rain", 400, e);
      let under = 0;
      run((dt) => { stepWeather(wx, dt, e); under += wx.drops.filter((d) => Math.abs(d.x - 500) < 40 && d.y > 520 && d.y < 600).length; }, 2);
      return under;
    };
    expect(count({ x: 500, y: 500 })).toBeLessThan(count(null) * 0.5);
  });
});

describe("snow", () => {
  it("settles on surfaces facing up and melts away by day", () => {
    const e = env();
    const wx = makeWeather("snow", 300, e);
    run((dt) => stepWeather(wx, dt, e), 20, 30);
    expect(wx.settledTotal).toBeGreaterThan(20);
    for (const s of wx.settled) expect(meltShape(s).alpha).toBeGreaterThan(0);
    // Stop the snow and let it melt.
    wx.flakes = [];
    run((dt) => stepWeather(wx, dt, e), 70, 10);
    expect(wx.settled.length).toBe(0);
  });

  it("doesn't settle on a steep surface", () => {
    const m = makeMap();
    for (let k = 0; k < m.px.length; k += 3) if (m.px[k] !== 255) m.px[k + 1] = (GROUND << 5) | 3; // walls everywhere
    const e = env({ map: m });
    const wx = makeWeather("snow", 300, e);
    run((dt) => stepWeather(wx, dt, e), 10, 30);
    expect(wx.settledTotal).toBe(0);
  });
});

describe("the storm", () => {
  it("flashes within a few seconds and the thunder shakes the picture a moment later", () => {
    const e = env();
    const wx = makeWeather("storm", 50, e);
    let flashed = false;
    run((dt) => { stepWeather(wx, dt, e); if (wx.flash > 0) flashed = true; }, 9);
    expect(flashed).toBe(true);
    expect(wx.shakes).toBeGreaterThanOrEqual(1);
  });

  it("the shake is a few pixels and dies away within a second", () => {
    const early = thunderShake(0.02)!;
    expect(Math.abs(early.x)).toBeGreaterThan(0.5);
    expect(Math.abs(early.x)).toBeLessThanOrEqual(3);
    expect(Math.abs(thunderShake(0.7)!.x)).toBeLessThan(0.2);
    expect(thunderShake(0.9)).toBeNull();
  });
});

describe("fireflies", () => {
  it("wander but stay over the clover", () => {
    const list = makeFireflies(14, 1000, 600, rand);
    let t = 0;
    run((dt) => { stepFireflies(list, dt, { w: 1000, h: 600, pointer: null, pointerSpeed: 0, wind: 0, t, rand }); t += dt; }, 30, 30);
    const b = bounds(1000, 600);
    for (const f of list) {
      expect(f.x).toBeGreaterThan(b.x0 - 40);
      expect(f.x).toBeLessThan(b.x1 + 40);
      expect(f.y).toBeGreaterThan(b.y0 - 40);
      expect(f.y).toBeLessThan(b.y1 + 40);
    }
  });

  it("gather round the pointer like a lantern, and scatter when it moves fast", () => {
    const list = makeFireflies(14, 1000, 600, rand);
    const pointer = { x: 500, y: 400 };
    for (const f of list) { f.x = 500 + (rand() - 0.5) * 300; f.y = 400 + (rand() - 0.5) * 200; }
    let t = 0;
    run((dt) => { stepFireflies(list, dt, { w: 1000, h: 600, pointer, pointerSpeed: 0, wind: 0, t, rand }); t += dt; }, 6, 30);
    const mean = () => list.reduce((s, f) => s + Math.hypot(f.x - 500, f.y - 400), 0) / list.length;
    expect(mean()).toBeLessThan(70);
    const before = mean();
    run((dt) => { stepFireflies(list, dt, { w: 1000, h: 600, pointer, pointerSpeed: 3000, wind: 0, t, rand }); t += dt; }, 0.5, 30);
    expect(mean()).toBeGreaterThan(before + 20);
  });
});

describe("pollen", () => {
  it("drifts off on the breeze and is gone after a few seconds", () => {
    let grains = puff({ x: 500, y: 300 }, 40, rand);
    for (let i = 0; i < 60; i++) grains = stepPollen(grains, 1 / 30, { wind: 200, rand });
    const meanX = grains.reduce((s, g) => s + g.x, 0) / grains.length;
    expect(meanX).toBeGreaterThan(510);
    for (let i = 0; i < 200; i++) grains = stepPollen(grains, 1 / 30, { wind: 0, rand });
    expect(grains.length).toBe(0);
  });
});

describe("the bee", () => {
  const flower = { x: 800, y: 330, r: 36 };
  it("flies in to the open flower, and leaves when it closes", () => {
    let bee = makeBee(flower, 1000, 600, rand);
    let reached = false;
    run((dt) => {
      bee = stepBee(bee!, dt, { w: 1000, h: 600, flower, open: true, pointer: null, rand })!;
      if (Math.hypot(bee.x - flower.x, bee.y - flower.y) < flower.r * 1.2) reached = true;
    }, 4);
    expect(reached).toBe(true);
    let gone = false;
    run((dt) => { if (!gone) { const next = stepBee(bee, dt, { w: 1000, h: 600, flower, open: false, pointer: null, rand }); if (next) bee = next; else gone = true; } }, 6);
    expect(gone).toBe(true);
  });

  it("dodges the pointer", () => {
    const bee = makeBee(flower, 1000, 600, rand);
    bee.x = 800; bee.y = 300; bee.vx = 0; bee.vy = 0; bee.arrived = true; bee.mode = "visiting"; bee.spotLeft = 5; bee.spot = { x: 800, y: 300 };
    stepBee(bee, 0.1, { w: 1000, h: 600, flower, open: true, pointer: { x: 790, y: 300 }, rand });
    expect(bee.x).toBeGreaterThan(800);
  });
});

describe("dew", () => {
  it("forms on a leaf top, slides downhill, drips off the edge and lands", () => {
    const e = env();
    let drop = null;
    for (let i = 0; i < 20 && !drop; i++) drop = spawnDew(e.map!, 1000, 1000, rand);
    expect(drop).not.toBeNull();
    const start = { x: drop!.x, y: drop!.y };
    let dew = [drop!];
    let landed = 0;
    let slid = false;
    run((dt) => {
      const r = stepDew(dew, dt, e);
      dew = r.dew;
      landed += r.landed.length;
      if (dew[0] && dew[0].mode !== "forming" && Math.hypot(dew[0].x - start.x, dew[0].y - start.y) > 3) slid = true;
    }, 20, 30);
    expect(slid).toBe(true);
    expect(dew.length).toBe(0);
    expect(landed).toBe(1);
  });
});

describe("the sun and moon arc", () => {
  it("carries the same body to its new place", () => {
    const arc = startArc("dawn", "day");
    expect(arc.bodies).toHaveLength(1);
    while (stepArc(arc, 1 / 30));
    expect(arc.bodies[0]!.s.x).toBeCloseTo(SPOTS.day.u, 1);
    expect(arcAlpha(arc)).toBe(0);
  });

  it("sets the old body on the right while the new one rises on the left", () => {
    const arc = startArc("day", "night");
    const [sun, moon] = arc.bodies;
    expect(sun!.body).toBe("sun");
    expect(moon!.body).toBe("moon");
    while (stepArc(arc, 1 / 30));
    expect(sun!.s.x).toBeGreaterThan(1);
    expect(moon!.s.x).toBeCloseTo(SPOTS.night.u, 1);
  });

  it("stays in the sky between the headline and the chip", () => {
    for (const u of [0, 0.25, 0.5, 0.75, 1]) {
      const p = arcPoint(u);
      expect(p.x).toBeGreaterThanOrEqual(0.45);
      expect(p.x).toBeLessThanOrEqual(0.75);
      expect(p.y).toBeLessThanOrEqual(0.215);
    }
    expect(arcPoint(0.5).y).toBeLessThan(0.08);
  });
});

describe("the wobbly spring (swinging labels)", () => {
  it("swings past rest and settles", () => {
    let s = { x: 0, v: 40 };
    let crossed = false;
    run((dt) => { s = stepSpringWith(s, 0, dt, 90, 0.22); if (s.x < -0.2) crossed = true; }, 4, 60);
    expect(crossed).toBe(true);
    expect(settled(s, 0, 0.05)).toBe(true);
  });
});
