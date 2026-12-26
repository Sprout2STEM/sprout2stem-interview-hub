import { describe, expect, it } from "vitest";
import { bumpFloats, makeFloat, springEasing } from "@/lib/call/motion";
import { atRest, makeAfloat, makeLetter, stepAfloat, stepLetter, stepPendulum, type Forces } from "@/lib/sea/bodies";
import { burst, stepBits } from "@/lib/sea/burst";
import { inside, makeBubble, makeFish, makeJelly, makeSub, openWater, stepBubbles, stepFish, stepJelly, stepSub, type Bubble, type Crumb, type Sea } from "@/lib/sea/life";
import { causticTile, pressureOn, RippleField } from "@/lib/sea/ripple";
import { Pace, type Verdict } from "@/lib/sea/pace";
import { makeRope, stepRope } from "@/lib/sea/rope";
import { stepHull, Waterline, type Hull } from "@/lib/sea/waterline";

/** The same numbers every run (mulberry32). */
function dice(seed = 1) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const FRAME = 1 / 60;
const sea = (over: Partial<Sea> = {}): Sea => ({ w: 1200, h: 800, top: -400, floor: 5000, solids: [], words: [], pointer: null, t: 0, rand: dice(), ...over });
const run = (seconds: number, f: (t: number) => void) => { for (let i = 0; i < seconds * 60; i++) f(i * FRAME); };

describe("the water", () => {
  it("a push spreads as a ring, the same distance each way", () => {
    const f = new RippleField(81, 81);
    f.push(40, 40, 3, 1);
    for (let i = 0; i < 40; i++) f.step();
    const crest = (dx: number, dy: number) => {
      let at = 0, most = 0;
      for (let r = 4; r < 36; r++) { const v = Math.abs(f.at(40 + dx * r, 40 + dy * r)); if (v > most) { most = v; at = r; } }
      return at;
    };
    expect(crest(1, 0)).toBeGreaterThan(10);
    expect(new Set([crest(1, 0), crest(-1, 0), crest(0, 1), crest(0, -1)]).size).toBe(1);
  });

  it("a wave bounces off a solid block and never gets inside or through it", () => {
    const open = new RippleField(120, 60), blocked = new RippleField(120, 60);
    blocked.setSolids([{ left: 70, right: 76, top: 0, bottom: 60 }]);
    for (const f of [open, blocked]) f.push(50, 30, 4, 1);
    let behindOpen = 0, behindBlocked = 0, echo = 0;
    for (let i = 0; i < 110; i++) {
      open.step();
      blocked.step();
      behindOpen = Math.max(behindOpen, Math.abs(open.at(90, 30)));
      behindBlocked = Math.max(behindBlocked, Math.abs(blocked.at(90, 30)), Math.abs(blocked.at(73, 30)));
      if (i > 60) echo = Math.max(echo, Math.abs(blocked.at(60, 30) - open.at(60, 30)));
    }
    expect(behindOpen).toBeGreaterThan(0.02);
    expect(behindBlocked).toBe(0);
    expect(echo).toBeGreaterThan(0.02);
  });

  it("always dies down to perfectly still, so the page can stop working", () => {
    const f = new RippleField(100, 80);
    f.setSolids([{ left: 20, right: 50, top: 20, bottom: 40 }]);
    for (let k = 0; k < 10; k++) f.push(60 + k, 50, 4, 1.8);
    let steps = 0;
    while (f.energy > 0 && steps < 6000) { f.step(); steps++; expect(f.energy).toBeLessThan(20); }
    expect(steps).toBeLessThan(6000); // under 50 seconds, most of it far too faint to see
    expect(f.height.every((h) => h === 0)).toBe(true);
  });

  it("stays with the page when it scrolls", () => {
    const f = new RippleField(20, 20);
    f.height[10 * 20 + 5] = 1;
    f.shiftRows(3);
    expect(f.at(5, 7)).toBe(1);
    f.shiftRows(-5);
    expect(f.at(5, 12)).toBe(1);
    f.shiftRows(400);
    expect(f.height.every((h) => h === 0)).toBe(true);
  });

  it("pushes a block away from the side the wave is on", () => {
    const f = new RippleField(60, 60);
    const block = { left: 25, right: 35, top: 25, bottom: 35 };
    f.setSolids([block]);
    for (let y = 20; y < 40; y++) for (let x = 20; x < 25; x++) f.height[y * 60 + x] = 1;
    const p = pressureOn(f, block);
    expect(p.x).toBeGreaterThan(0.5);
    expect(Math.abs(p.y)).toBeLessThan(0.01);
  });

  it("a passing wave rocks a block, and it's at rest again within a few seconds, long before the water is", () => {
    const f = new RippleField(228, 128);
    const box = { left: 60, right: 110, top: 50, bottom: 85 };
    f.setSolids([box]);
    f.push(30, 60, 26 / 6, 1.7);
    const b = makeAfloat(300, 210, false);
    let most = 0, lastMoved = 0;
    run(12, (t) => {
      f.step();
      f.step();
      if (stepAfloat(b, FRAME, { push: pressureOn(f, box), scroll: 0, pointer: null, glow: 0 })) lastMoved = t;
      most = Math.max(most, Math.abs(b.x.x), Math.abs(b.y.x));
    });
    expect(most).toBeGreaterThan(0.8);
    expect(lastMoved).toBeLessThan(6);
  });

  it("sunlight's net repeats without a seam", () => {
    const t = causticTile(64, 12, dice());
    let seam = 0, within = 0;
    for (let y = 0; y < 64; y++) {
      seam += Math.abs(t[y * 64 + 63]! - t[y * 64]!);
      within += Math.abs(t[y * 64 + 30]! - t[y * 64 + 31]!);
    }
    expect(seam).toBeLessThan(within * 3 + 640);
    expect(Math.max(...t)).toBeGreaterThan(200);
  });
});

describe("the waterline and the boat", () => {
  it("a splash travels along the surface and settles", () => {
    const w = new Waterline(1200, 0);
    w.splash(600, 300);
    let far = 0;
    run(3, () => { w.step(FRAME); far = Math.max(far, Math.abs(w.at(780))); });
    expect(far).toBeGreaterThan(1);
    run(12, () => w.step(FRAME));
    expect(Math.abs(w.at(600))).toBeLessThan(0.3);
  });

  it("the boat, dropped from high up, hits the water, floats, and drifts back to its mooring level", () => {
    const w = new Waterline(1200, 0);
    const b: Hull = { x: 160, y: -180, vx: 0, vy: 0, angle: 25, spin: 0, wet: false };
    let hit = 0, deepest = -999;
    run(14, () => {
      const now = stepHull(b, FRAME, w, 300, 50, null);
      if (now) w.splash(300 + b.x, now);
      hit = Math.max(hit, now);
      deepest = Math.max(deepest, b.y);
      w.step(FRAME);
    });
    expect(hit).toBeGreaterThan(300);
    expect(deepest).toBeGreaterThan(3); // it dips under before it bobs up
    expect(Math.abs(b.y)).toBeLessThan(2);
    expect(Math.abs(b.x)).toBeLessThan(6);
    expect(Math.abs(b.angle)).toBeLessThan(2);
  });
});

describe("the page's blocks", () => {
  const calm: Forces = { push: { x: 0, y: 0, turn: 0 }, scroll: 0, pointer: null, glow: 0 };

  it("rock when a wave hits, then come to rest exactly where the layout put them", () => {
    const b = makeAfloat(280, 200, false);
    run(0.2, () => stepAfloat(b, FRAME, { ...calm, push: { x: 0.8, y: -0.5, turn: 0.6 } }));
    expect(b.x.x).toBeGreaterThan(1);
    let moving = true, t = 0;
    while (moving && t < 20) { moving = stepAfloat(b, FRAME, calm); t += FRAME; }
    expect(t).toBeLessThan(6);
    for (const s of [b.x, b.y, b.turn, b.tipX, b.tipY, b.glow]) expect(s).toEqual({ x: 0, v: 0 });
  });

  it("forms and big blocks hardly move and never turn, however hard they're hit", () => {
    const b = makeAfloat(700, 900, true);
    let most = 0;
    run(2, () => {
      stepAfloat(b, FRAME, { push: { x: 5, y: 5, turn: 5 }, scroll: 6000, pointer: { x: 0.5, y: 0.5 }, glow: 1 });
      most = Math.max(most, Math.abs(b.x.x), Math.abs(b.y.x));
      expect([b.turn.x, b.tipX.x, b.tipY.x]).toEqual([0, 0, 0]);
    });
    expect(most).toBeLessThanOrEqual(3);
  });

  it("move the same on a slow computer as on a fast one", () => {
    const end = (fps: number) => {
      const b = makeAfloat(280, 200, false);
      b.y.v = -150;
      for (let i = 0; i < fps / 2; i++) stepAfloat(b, 1 / fps, calm);
      return b.y.x;
    };
    expect(Math.abs(end(20) - end(120))).toBeLessThan(0.6);
  });

  it("a ticket swings and stops; a flung letter finds its place again", () => {
    const p = { x: 0, v: 55 };
    let most = 0;
    run(12, () => { stepPendulum(p, FRAME); most = Math.max(most, Math.abs(p.x)); });
    expect(most).toBeGreaterThan(4);
    expect(atRest(p, 0, 0.1)).toBe(true);
    const l = makeLetter(3);
    l.y.v = -760;
    l.turn.v = 900;
    run(10, () => stepLetter(l, FRAME, null));
    expect(Math.hypot(l.x.x, l.y.x, l.turn.x)).toBeLessThan(0.1);
  });
});

describe("what lives in the water", () => {
  const block = { left: 400, right: 800, top: 300, bottom: 500 };

  it("bubbles rise, slide out from under a block, and pop at the surface", () => {
    const s = sea({ top: 0, solids: [block] });
    let list: Bubble[] = [makeBubble(560, 780, 6, s.rand)];
    let popped = 0, under = false;
    run(26, (t) => {
      s.t = t;
      list = stepBubbles(list, FRAME, s, (_, atSurface) => { if (atSurface) popped++; });
      for (const b of list) {
        expect(inside(block, b.x, b.y, -1)).toBe(false);
        if (Math.abs(b.y - 506) < 3) under = true;
      }
    });
    expect(under).toBe(true);
    expect(popped).toBe(1);
  });

  it("a bubble trapped under a block as wide as the phone pops instead of sticking", () => {
    const s = sea({ w: 390, solids: [{ left: 12, right: 378, top: 100, bottom: 300 }] });
    let list = [makeBubble(200, 330, 5, s.rand)];
    run(8, () => { list = stepBubbles(list, FRAME, s, () => {}); });
    expect(list).toHaveLength(0);
  });

  it("fish keep moving, go round blocks, stay underwater, and eat what's dropped", () => {
    const s = sea({ top: 60, floor: 760, solids: [block] });
    const fish = makeFish(12, s);
    const crumb: Crumb = { x: 200, y: 400, vy: 0, age: 0 };
    let deep = 0;
    run(12, (t) => {
      s.t = t;
      stepFish(fish, FRAME, s, crumb.age < 9 ? [crumb] : []);
      for (const f of fish) {
        expect(Number.isFinite(f.x + f.y)).toBe(true);
        if (t > 3 && inside(block, f.x, f.y, -24)) deep++;
      }
    });
    expect(deep).toBe(0);
    expect(crumb.age).toBeGreaterThan(9);
    for (const f of fish) {
      expect(Math.hypot(f.vx, f.vy)).toBeGreaterThan(15);
      expect(f.y).toBeGreaterThan(30);
      expect(f.y).toBeLessThan(800);
    }
  });

  it("a fast pointer scatters the school", () => {
    const s = sea();
    const fish = makeFish(1, s);
    Object.assign(fish[0]!, { x: 600, y: 400, vx: 40, vy: 0 });
    s.pointer = { x: 640, y: 400, vx: -1500, vy: 0 };
    run(0.5, () => stepFish(fish, FRAME, s, []));
    expect(fish[0]!.x).toBeLessThan(560);
  });

  it("the sub follows the pointer without sitting on it, and comes back after a long scroll", () => {
    const s = sea({ pointer: { x: 900, y: 400, vx: 0, vy: 0 } });
    const sub = makeSub(s);
    run(8, (t) => { s.t = t; stepSub(sub, FRAME, s, 0); });
    const d = Math.hypot(sub.x - 900, sub.y - 400);
    expect(d).toBeGreaterThan(70);
    expect(d).toBeLessThan(230);
    sub.y -= 3000;
    run(6, () => stepSub(sub, FRAME, s, 0));
    expect(sub.y).toBeGreaterThan(0);
    expect(sub.y).toBeLessThan(800);
  });

  it("the jellyfish swims by its beats, and its arms never stretch", () => {
    const s = sea({ top: 0, floor: 790 });
    const j = makeJelly(s, 24);
    run(30, (t) => { s.t = t; stepJelly(j, FRAME, s); });
    expect(j.y).toBeGreaterThan(-140);
    expect(j.y).toBeLessThan(940);
    for (const a of j.arms) for (let i = 1; i < a.x.length; i++) expect(Math.hypot(a.x[i]! - a.x[i - 1]!, a.y[i]! - a.y[i - 1]!)).toBeCloseTo(a.rod, 0);
  });

  it("seaweed stands up and bends with the current", () => {
    const r = makeRope(100, 100, 9, 8, true);
    run(4, () => stepRope(r, FRAME, { x: 100, y: 100 }, () => [70, -120]));
    expect(r.x[0]).toBe(100);
    expect(r.x[8]).toBeGreaterThan(115);
    expect(r.y[8]).toBeLessThan(60);
  });

  it("finds no open water when blocks fill the window", () => {
    expect(openWater(sea({ solids: [{ left: -10, right: 1300, top: -10, bottom: 900 }] }))).toBeNull();
  });
});

describe("bursts", () => {
  it("splashed drops go up and vanish where they meet the water again, never falling over the words below", () => {
    let bits = burst("splash", 300, 400, dice());
    let highest = 400, lowest = 0;
    run(2, () => {
      bits = stepBits(bits, FRAME, 1200, 800, []);
      for (const b of bits) { highest = Math.min(highest, b.y); lowest = Math.max(lowest, b.y); }
    });
    expect(highest).toBeLessThan(385);
    expect(lowest).toBeLessThan(410);
    expect(bits).toHaveLength(0);
  });

  it("confetti lands on top of a block, rests, and is gone within a few seconds", () => {
    const ledge = { left: 0, right: 1200, top: 600, bottom: 700 };
    let bits = burst("celebrate", 600, 400, dice());
    let rested = 0;
    run(7, () => { bits = stepBits(bits, FRAME, 1200, 800, [ledge]); rested = Math.max(rested, bits.filter((b) => b.resting && b.y === 600).length); });
    expect(rested).toBeGreaterThan(20);
    expect(bits).toHaveLength(0);
  });

  it("reactions in a call push each other apart and stay in the picture", () => {
    const a = makeFloat(100, 300, () => 0.5), b = makeFloat(104, 300, () => 0.5);
    run(1.5, () => { bumpFloats([a, b], FRAME, 900); a.x += a.vx * FRAME; b.x += b.vx * FRAME; });
    expect(b.x - a.x).toBeGreaterThan(30);
    expect(springEasing()).toMatch(/^linear\(0, .*, 1\)$/);
  });
});

describe("staying smooth", () => {
  /** Runs frames `gap(i)` ms apart for `seconds`, following the advice; returns each change. */
  function advice(gap: (i: number) => number, seconds: number, work = 2, best = 3) {
    const pace = new Pace();
    const said: Verdict[] = [];
    let now = 0, tier = best;
    for (let i = 0; now < seconds * 1000; i++) {
      const since = gap(i);
      now += since;
      const v = pace.frame(now, since, work, tier, best);
      if (v === "keep") continue;
      said.push(v);
      if (v === "stop") break;
      tier = v === "least" ? 1 : tier + (v === "more" ? 1 : -1);
    }
    return { said, tier };
  }

  it("a hiccup while the page loads changes nothing", () => {
    expect(advice((i) => (i < 8 ? 140 : 16.7), 20)).toEqual({ said: [], tier: 3 });
  });
  it("a slow computer gets less, and one that can't manage the least gets none", () => {
    // Sometimes on the beat, often not: that's what choppy is.
    expect(advice((i) => (i % 2 ? 16.7 : 33.4), 20)).toEqual({ said: ["less", "less"], tier: 1 });
    expect(advice(() => 50, 20)).toEqual({ said: ["least", "stop"], tier: 1 });
  });
  it("a steady 30 frames a second (battery saver, Low Power Mode) is left alone", () => {
    expect(advice(() => 33.4, 60)).toEqual({ said: [], tier: 3 });
    expect(advice((i) => (i % 30 ? 33.4 : 66.8), 60)).toEqual({ said: [], tier: 3 });
  });
  it("goes back up after a good long run, but doesn't keep hopping", () => {
    expect(advice((i) => (i < 90 && i % 2 ? 33.4 : 16.7), 30)).toEqual({ said: ["less", "more"], tier: 3 });
    let hops = 0;
    const pace = new Pace();
    for (let i = 0, now = 0, tier = 3; i < 20_000; i++) {
      const since = tier === 3 && i % 2 ? 33.4 : 16.7;
      now += since;
      const v = pace.frame(now, since, 2, tier, 3);
      if (v !== "keep") { hops++; tier += v === "more" ? 1 : -1; }
    }
    expect(hops).toBe(5);
  });
  it("coming back to a hidden tab isn't a slow frame", () => {
    expect(advice((i) => (i % 40 === 0 ? 5000 : 16.7), 60).said).toEqual([]);
  });
});
