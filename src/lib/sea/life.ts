import { shiftRope, stepRope, makeRope, type Rope } from "./rope";
import type { Box } from "./ripple";

/**
 * What lives in the water behind the page: a school of fish, bubbles, glowing specks, a jellyfish and
 * the Sprout2STEM robot sub. They live in the window, and the page's blocks are solid to them. Pure
 * numbers: window pixels (down is positive) and seconds.
 */
export interface Sea {
  w: number;
  h: number;
  /** The waterline and the sea floor, in the window (they scroll with the page). */
  top: number;
  floor: number;
  solids: readonly Box[];
  /** Words straight on the water: the sub and the jellyfish keep out from behind them. */
  words: readonly Box[];
  /** The pointer while it's in the water, with its speed. */
  pointer: { x: number; y: number; vx: number; vy: number } | null;
  t: number;
  rand: () => number;
}

const TAU = Math.PI * 2;
export const inside = (b: Box, x: number, y: number, by = 0) => x > b.left - by && x < b.right + by && y > b.top - by && y < b.bottom + by;

/** The shortest way out of a box from a point inside it. */
export function wayOut(b: Box, x: number, y: number, by = 0): { nx: number; ny: number; depth: number } {
  const l = x - (b.left - by), r = b.right + by - x, t = y - (b.top - by), d = b.bottom + by - y;
  const least = Math.min(l, r, t, d);
  return least === l ? { nx: -1, ny: 0, depth: l } : least === r ? { nx: 1, ny: 0, depth: r } : least === t ? { nx: 0, ny: -1, depth: t } : { nx: 0, ny: 1, depth: d };
}

// ───────────── Bubbles ─────────────
export interface Bubble { x: number; y: number; vx: number; vy: number; r: number; seed: number; age: number; stuck: number }
export const makeBubble = (x: number, y: number, r: number, rand: () => number): Bubble => ({ x, y, vx: (rand() - 0.5) * 30, vy: -20, r, seed: rand() * TAU, age: 0, stuck: 0 });

/** Bubbles rise (big ones faster), wobble, slide along the underside of blocks, and pop at the surface. */
export function stepBubbles(list: Bubble[], dt: number, sea: Sea, popped: (b: Bubble, atSurface: boolean) => void): Bubble[] {
  const h = Math.min(dt, 1 / 30);
  return list.filter((b) => {
    b.age += h;
    const rise = 34 + b.r * 15;
    b.vy += (-rise - b.vy) * 3.2 * h;
    b.vx += (Math.sin(sea.t * 4.2 + b.seed) * 16 - b.vx) * 2.4 * h;
    if (sea.pointer) {
      const dx = b.x - sea.pointer.x, dy = b.y - sea.pointer.y;
      const d = Math.hypot(dx, dy);
      if (d < 90) {
        const near = 1 - d / 90;
        b.vx += (sea.pointer.vx * 0.9 + (dx / (d || 1)) * 90) * near * 6 * h;
        b.vy += (sea.pointer.vy * 0.9 + (dy / (d || 1)) * 60) * near * 6 * h;
      }
    }
    b.x += b.vx * h;
    b.y += b.vy * h;
    let stuck = false;
    for (const s of sea.solids) {
      if (!inside(s, b.x, b.y, b.r)) continue;
      const out = wayOut(s, b.x, b.y, b.r);
      b.x += out.nx * out.depth;
      b.y += out.ny * out.depth;
      if (out.ny === 1) {
        // Under a block: roll toward the nearer end, if there's open water past it.
        const leftOpen = s.left > 14, rightOpen = s.right < sea.w - 14;
        const goLeft = leftOpen && (!rightOpen || b.x - s.left < s.right - b.x);
        b.vy = Math.max(b.vy, 0) * 0.3;
        b.vx += ((goLeft ? -1 : rightOpen ? 1 : 0) * 70 - b.vx) * 5 * h;
        stuck = !leftOpen && !rightOpen;
      } else if (out.nx) b.vx = out.nx * Math.abs(b.vx) * 0.5;
    }
    b.stuck = stuck ? b.stuck + h : 0;
    if (b.y < sea.top + b.r) {
      popped(b, true);
      return false;
    }
    if (b.stuck > 1.6 || b.age > 26) {
      popped(b, false);
      return false;
    }
    return b.y > -40 && b.x > -40 && b.x < sea.w + 40;
  });
}

// ───────────── Fish ─────────────
export interface Fish { x: number; y: number; vx: number; vy: number; kind: number; size: number; seed: number; fright: number }
export interface Crumb { x: number; y: number; vy: number; age: number }

/** A place in open water, or null if the page's blocks fill the window. */
export function openWater(sea: Sea, by = 24): { x: number; y: number } | null {
  const top = Math.max(0, sea.top) + 40, floor = Math.min(sea.h, sea.floor) - 20;
  if (floor - top < 40) return null;
  for (let i = 0; i < 14; i++) {
    const x = 20 + sea.rand() * (sea.w - 40), y = top + sea.rand() * (floor - top);
    if (!sea.solids.some((s) => inside(s, x, y, by)) && !sea.words.some((s) => inside(s, x, y, by))) return { x, y };
  }
  return null;
}

export function makeFish(n: number, sea: Sea): Fish[] {
  return Array.from({ length: n }, (_, i) => {
    const at = openWater(sea) ?? { x: sea.rand() * sea.w, y: sea.h * (0.5 + sea.rand() * 0.5) };
    const dir = sea.rand() < 0.5 ? -1 : 1;
    return { ...at, vx: dir * 50, vy: 0, kind: i % 4, size: i % 5 === 0 ? 2 : 1, seed: sea.rand() * 100, fright: 0 };
  });
}

/** A school: keep together, keep apart, swim the same way; dodge blocks and a fast pointer; chase crumbs. */
export function stepFish(list: Fish[], dt: number, sea: Sea, crumbs: Crumb[]) {
  const h = Math.min(dt, 1 / 30);
  const top = Math.max(-60, sea.top) + 26, floor = Math.min(sea.h + 60, sea.floor) - 18;
  const quick = sea.pointer ? Math.hypot(sea.pointer.vx, sea.pointer.vy) : 0;
  for (const f of list) {
    let ax = 0, ay = 0, n = 0, cx = 0, cy = 0, mx = 0, my = 0;
    for (const o of list) {
      if (o === f) continue;
      const dx = o.x - f.x, dy = o.y - f.y;
      const d = Math.hypot(dx, dy);
      if (d > 150) continue;
      n++;
      cx += o.x; cy += o.y; mx += o.vx; my += o.vy;
      if (d < 30 && d > 0.01) {
        ax -= (dx / d) * (30 - d) * 9;
        ay -= (dy / d) * (30 - d) * 9;
      }
    }
    if (n) {
      ax += (cx / n - f.x) * 0.55 + (mx / n - f.vx) * 0.7;
      ay += (cy / n - f.y) * 0.55 + (my / n - f.vy) * 0.7;
    }
    // Each has a mind of its own.
    ax += Math.cos(sea.t * 0.31 + f.seed) * 34;
    ay += Math.sin(sea.t * 0.43 + f.seed * 1.7) * 20;
    let meal: Crumb | null = null, nearest = 260;
    for (const c of crumbs) {
      const d = Math.hypot(c.x - f.x, c.y - f.y);
      if (d < nearest) { nearest = d; meal = c; }
    }
    if (meal && f.fright < 0.2) {
      ax += ((meal.x - f.x) / (nearest || 1)) * 420;
      ay += ((meal.y - f.y) / (nearest || 1)) * 420;
      if (nearest < 12) meal.age = 99;
    }
    if (sea.pointer) {
      const dx = f.x - sea.pointer.x, dy = f.y - sea.pointer.y;
      const d = Math.hypot(dx, dy) || 1;
      const scare = quick > 700 ? 200 : 78;
      if (d < scare) {
        const push = (1 - d / scare) * (quick > 700 ? 2600 : 700);
        ax += (dx / d) * push;
        ay += (dy / d) * push;
        if (quick > 700) f.fright = 1;
      }
    }
    for (const s of sea.solids) {
      if (!inside(s, f.x, f.y, 34)) continue;
      const out = wayOut(s, f.x, f.y, 34);
      ax += out.nx * out.depth * 26;
      ay += out.ny * out.depth * 26;
    }
    if (f.y < top) ay += (top - f.y) * 22;
    if (f.y > floor) ay -= (f.y - floor) * 22;
    f.fright = Math.max(0, f.fright - h * 0.9);
    f.vx += ax * h;
    f.vy += ay * h;
    f.vy -= f.vy * 1.4 * h; // fish swim mostly level
    const speed = Math.hypot(f.vx, f.vy) || 1;
    const least = 34, most = 78 + f.fright * 260 + (meal ? 70 : 0);
    const want = Math.max(least, Math.min(most, speed));
    f.vx *= 1 + (want / speed - 1) * Math.min(1, 6 * h);
    f.vy *= 1 + (want / speed - 1) * Math.min(1, 6 * h);
    f.x += f.vx * h;
    f.y += f.vy * h;
    // Out one side, back in from the other.
    if (f.x < -50) f.x = sea.w + 44;
    else if (f.x > sea.w + 50) f.x = -44;
    if (f.y < -90 && sea.top < -140) f.y = sea.h + 60;
    else if (f.y > sea.h + 90) f.y = Math.max(sea.top + 40, -60);
  }
}

export function stepCrumbs(list: Crumb[], dt: number, sea: Sea): Crumb[] {
  return list.filter((c) => {
    c.age += dt;
    c.vy += (26 - c.vy) * 3 * dt;
    c.x += Math.sin(sea.t * 3 + c.y * 0.05) * 9 * dt;
    c.y += c.vy * dt;
    return c.age < 9 && c.y < sea.floor && !sea.solids.some((s) => inside(s, c.x, c.y));
  });
}

// ───────────── Specks of living light ─────────────
export interface Speck { x: number; y: number; vx: number; vy: number; seed: number; light: number; near: number }
export const makeSpecks = (n: number, sea: Sea): Speck[] =>
  Array.from({ length: n }, () => ({ x: sea.rand() * sea.w, y: sea.rand() * sea.h, vx: 0, vy: 0, seed: sea.rand() * TAU, light: 0, near: 0.4 + sea.rand() * 0.6 }));

/** They drift on slow currents, swirl round the pointer's wake, and light up as a wave passes (`wave`: the water's height there). */
export function stepSpecks(list: Speck[], dt: number, sea: Sea, wave: (x: number, y: number) => number) {
  const h = Math.min(dt, 1 / 30);
  for (const s of list) {
    const cur = Math.sin(s.y * 0.009 + sea.t * 0.22 + s.seed * 0.3) * 13;
    const lift = Math.cos(s.x * 0.011 - sea.t * 0.17 + s.seed) * 9;
    s.vx += (cur - s.vx) * 1.6 * h;
    s.vy += (lift - s.vy) * 1.6 * h;
    if (sea.pointer) {
      const dx = s.x - sea.pointer.x, dy = s.y - sea.pointer.y;
      const d = Math.hypot(dx, dy) || 1;
      if (d < 130) {
        const near = 1 - d / 130;
        // Dragged along, and round: a little whirlpool.
        s.vx += (sea.pointer.vx * 0.55 - (dy / d) * 130) * near * 5 * h;
        s.vy += (sea.pointer.vy * 0.55 + (dx / d) * 130) * near * 5 * h;
        s.light = Math.min(1, s.light + near * 3 * h);
      }
    }
    s.light = Math.max(0, Math.min(1, Math.max(s.light - 0.7 * h, Math.abs(wave(s.x, s.y)) * 2.4)));
    s.x += s.vx * h;
    s.y += s.vy * h;
    if (s.x < -4) s.x += sea.w + 8; else if (s.x > sea.w + 4) s.x -= sea.w + 8;
    if (s.y < -4) s.y += sea.h + 8; else if (s.y > sea.h + 4) s.y -= sea.h + 8;
  }
}

// ───────────── The robot sub ─────────────
export interface Sub { x: number; y: number; vx: number; vy: number; tilt: number; tiltV: number; facing: number; roll: number; goal: { x: number; y: number }; goalFor: number; prop: number; thrust: number }
export const makeSub = (sea: Sea): Sub => {
  const at = openWater(sea, 60) ?? { x: sea.w * 0.85, y: sea.h * 0.8 };
  return { ...at, vx: 0, vy: 0, tilt: 0, tiltV: 0, facing: 1, roll: 0, goal: at, goalFor: 4, prop: 0, thrust: 0 };
};

/** It follows the pointer from a polite distance, or patrols; its motor has limits, so it swings round and overshoots. */
export function stepSub(s: Sub, dt: number, sea: Sea, pointerIdle: number) {
  const h = Math.min(dt, 1 / 30);
  s.goalFor -= h;
  if (sea.pointer && pointerIdle < 6) {
    const dx = s.x - sea.pointer.x, dy = s.y - sea.pointer.y;
    const d = Math.hypot(dx, dy) || 1;
    s.goal = { x: sea.pointer.x + (dx / d) * 150, y: sea.pointer.y + (dy / d) * 110 };
    s.goalFor = 1.5;
  } else if (s.goalFor <= 0) {
    s.goal = openWater(sea, 60) ?? s.goal;
    s.goalFor = 5 + sea.rand() * 5;
  }
  const most = 340;
  let ax = (s.goal.x - s.x) * 1.5 - s.vx * 1.7, ay = (s.goal.y - s.y) * 1.5 - s.vy * 1.9;
  const a = Math.hypot(ax, ay);
  if (a > most) { ax *= most / a; ay *= most / a; }
  s.thrust += (Math.min(1, a / most) - s.thrust) * 5 * h;
  for (const b of sea.solids) {
    if (!inside(b, s.x, s.y, 46)) continue;
    const out = wayOut(b, s.x, s.y, 46);
    ax += out.nx * out.depth * 15;
    ay += out.ny * out.depth * 15;
  }
  for (const b of sea.words) {
    if (!inside(b, s.x, s.y, 38)) continue;
    const out = wayOut(b, s.x, s.y, 38);
    ax += out.nx * Math.min(60, out.depth) * 7;
    ay += out.ny * Math.min(60, out.depth) * 7;
  }
  const top = Math.max(-80, sea.top) + 44, floor = Math.min(sea.h + 80, sea.floor) - 34;
  if (s.y < top) ay += (top - s.y) * 16;
  if (s.y > floor) ay -= (s.y - floor) * 16;
  s.vx += ax * h;
  s.vy += ay * h;
  s.x += s.vx * h;
  s.y += s.vy * h;
  const look = sea.pointer && pointerIdle < 6 ? sea.pointer.x - s.x : s.vx * 3;
  if (Math.abs(look) > 24) s.facing += (Math.sign(look) - s.facing) * Math.min(1, 5 * h);
  s.tiltV += ((Math.max(-22, Math.min(22, ax * 0.05)) - s.tilt) * 40 - s.tiltV * 5) * h;
  s.tilt += s.tiltV * h;
  s.roll = Math.max(0, s.roll - h * 1.3);
  s.prop += (4 + s.thrust * 26) * h;
  // Lost far off the window (a long scroll): come back in from the side it left by.
  if (s.y < -160) { s.y = sea.h + 90; s.vy = -60; s.goalFor = 0; }
  else if (s.y > sea.h + 160) { s.y = -90; s.vy = 60; s.goalFor = 0; }
}

// ───────────── The jellyfish ─────────────
export interface Jelly { x: number; y: number; vx: number; vy: number; beat: number; size: number; arms: Rope[]; seed: number }
const ARMS = 5;
const ARM_POINTS = 8;
export function makeJelly(sea: Sea, size: number): Jelly {
  const at = openWater(sea, 40) ?? { x: sea.w * 0.12, y: sea.h * 0.8 };
  return { ...at, vx: 0, vy: 0, beat: sea.rand(), size, seed: sea.rand() * TAU, arms: Array.from({ length: ARMS }, () => makeRope(at.x, at.y, ARM_POINTS, size * 0.42, false)) };
}

/** How squeezed the bell is, 0 (open) … 1. */
export const squeeze = (j: Jelly) => (j.beat < 0.3 ? Math.sin((j.beat / 0.3) * Math.PI * 0.5) : Math.cos(((j.beat - 0.3) / 0.7) * Math.PI * 0.5) ** 2);

/** Each beat throws water down and the bell up; between beats it sinks. The arms trail behind. */
export function stepJelly(j: Jelly, dt: number, sea: Sea) {
  const h = Math.min(dt, 1 / 30);
  j.beat += h * 0.42;
  if (j.beat >= 1) j.beat -= 1;
  const floor = Math.min(sea.h + 60, sea.floor) - j.size * 2.6, top = Math.max(-60, sea.top) + j.size * 2;
  const low = (j.y - top) / Math.max(1, floor - top); // near the floor it beats harder
  if (j.beat < 0.3) j.vy -= (60 + 110 * Math.max(0, Math.min(1, low))) * h;
  j.vy += (15 - j.vy * 0.9) * h;
  j.vx += (Math.sin(sea.t * 0.13 + j.seed) * 10 - j.vx * 0.8) * h;
  if (sea.pointer) {
    const dx = j.x - sea.pointer.x, dy = j.y - sea.pointer.y;
    const d = Math.hypot(dx, dy) || 1;
    if (d < 120) {
      j.vx += (dx / d) * (1 - d / 120) * 260 * h;
      j.vy += (dy / d) * (1 - d / 120) * 260 * h;
    }
  }
  for (const s of sea.solids) {
    if (!inside(s, j.x, j.y, j.size + 8)) continue;
    const out = wayOut(s, j.x, j.y, j.size + 8);
    j.vx += out.nx * out.depth * 5 * h;
    j.vy += out.ny * out.depth * 5 * h;
  }
  for (const s of sea.words) {
    if (!inside(s, j.x, j.y, j.size)) continue;
    j.vx += (j.x < (s.left + s.right) / 2 ? -1 : 1) * 34 * h;
  }
  j.x += j.vx * h;
  j.y += j.vy * h;
  if (j.y < top) j.vy += (top - j.y) * 3 * h;
  let jump = 0;
  if (j.y < -140) jump = sea.h + 220;
  else if (j.y > sea.h + 140) jump = -(sea.h + 220);
  const across = j.x < -80 ? sea.w + 150 : j.x > sea.w + 80 ? -(sea.w + 150) : 0;
  if (jump || across) {
    j.x += across;
    j.y += jump;
    for (const a of j.arms) shiftRope(a, across, jump);
  }
  const wide = j.size * (1 - 0.3 * squeeze(j));
  j.arms.forEach((a, k) => {
    const hold = { x: j.x + (k / (ARMS - 1) - 0.5) * wide * 1.5, y: j.y + j.size * 0.1 };
    stepRope(a, h, hold, (x, y, i) => [Math.sin(sea.t * 1.7 + i * 0.7 + k) * 22, 46], 0.94);
  });
}
