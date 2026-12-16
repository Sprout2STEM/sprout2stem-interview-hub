import { FLOWER, GROUND, surfaceAt, type SurfaceMap } from "./surface";

/**
 * The hero's live weather (components/fx/hero-life.tsx draws it): rain that lands on the clover at
 * its own depth and splashes, ripples where it lands on the ground, snow that settles on surfaces
 * facing up and melts, a push away from the pointer (the umbrella), the scroll's wind, and in a
 * storm the lightning and, a moment later, the thunder's shake. Pure numbers in the canvas's
 * pixels and seconds, stepped in fixed sub-steps so it behaves the same at any frame rate.
 */
export type Fall = "drizzle" | "rain" | "storm" | "snow";

export interface Pointer { x: number; y: number }

export interface Env {
  w: number;
  h: number;
  /** The surface map, once loaded; without it everything falls past the clover as before. */
  map: SurfaceMap | null;
  /** Sideways wind from scrolling, px/s. */
  wind: number;
  /** Where the umbrella is (the mouse, or a finger held down), or null. */
  pointer: Pointer | null;
  /** While the flower is a bud its head is smaller than the map's full bloom: only this circle (px) counts. */
  bud: { x: number; y: number; r: number } | null;
  /** Snow melts faster by day. */
  daylight: boolean;
  rand: () => number;
}

export interface Drop { x: number; y: number; vx: number; vy: number; depth: number; len: number; alpha: number }
export interface Bit { x: number; y: number; vx: number; vy: number; life: number; r: number }
export interface Ripple { x: number; y: number; age: number; life: number; squash: number; size: number }
export interface Flake { x: number; y: number; vx: number; vy: number; r: number; depth: number; phase: number; alpha: number }
export interface Settled { x: number; y: number; r: number; age: number; melt: number }

export interface Weather {
  fall: Fall;
  drops: Drop[];
  flakes: Flake[];
  bits: Bit[];
  ripples: Ripple[];
  settled: Settled[];
  /** Counters (the browser tests read them). */
  hits: number;
  settledTotal: number;
  shakes: number;
  t: number;
  /** Real seconds (the storm's lightning and thunder keep real time even when frames are slow). */
  clock: number;
  /** Lightning brightness 0–0.3, the time to the next flash, and when the thunder's shake starts. */
  flash: number;
  nextFlash: number;
  shakeAt: number | null;
  shakeStart: number | null;
}

export const DEPTH_TOLERANCE = 0.035;
export const UMBRELLA_RADIUS = 120;
const SUBSTEP = 1 / 60;
const GRAVITY = 900;
const MAX_BITS = 320;
const MAX_RIPPLES = 60;
export const MAX_SETTLED = 1500;
const BASE_WIND: Record<Fall, number> = { drizzle: -70, rain: -110, storm: -260, snow: -20 };

/** How many drops or flakes for a picture this wide (fewer on small screens and slow machines). */
export function countFor(fall: Fall, w: number, scale = 1): number {
  const per = { drizzle: 110, rain: 260, storm: 380, snow: 170 }[fall];
  return Math.round(per * Math.max(0.35, w / 1440) * scale);
}

/** Sideways push away from the umbrella: strongest at the pointer, nothing beyond UMBRELLA_RADIUS. */
export function umbrella(x: number, y: number, pointer: Pointer | null, strength: number): { ax: number; ay: number } {
  if (!pointer) return { ax: 0, ay: 0 };
  const dx = x - pointer.x;
  const dy = y - pointer.y;
  const d = Math.hypot(dx, dy);
  if (d >= UMBRELLA_RADIUS || d < 0.001) return { ax: d < 0.001 ? strength : 0, ay: 0 };
  const k = strength * (1 - d / UMBRELLA_RADIUS) ** 2;
  return { ax: (dx / d) * k, ay: Math.min(0, (dy / d) * k * 0.3) };
}

export type Landing = { at: "fall" } | { at: "gone" } | { at: "hidden" } | { at: "hit"; kind: number; depth: number; up: number };

/** Where a drop at `depth` is at (x, y): still falling, hitting a surface at its own depth, hidden behind a nearer one, or gone. */
export function landing(env: Env, x: number, y: number, depth: number): Landing {
  if (y > env.h + 30 || x < -80 || x > env.w + 80) return { at: "gone" };
  if (!env.map) return { at: "fall" };
  const s = surfaceAt(env.map, x / env.w, y / env.h);
  if (!s) return { at: "fall" };
  if (s.kind === FLOWER && env.bud && Math.hypot(x - env.bud.x, y - env.bud.y) > env.bud.r) return { at: "fall" };
  if (s.depth > depth + DEPTH_TOLERANCE) return { at: "fall" };
  if (s.depth < depth - DEPTH_TOLERANCE) return { at: "hidden" };
  return { at: "hit", kind: s.kind, depth: s.depth, up: s.up };
}

function newDrop(fall: Fall, env: Env, anywhere: boolean): Drop {
  const r = env.rand;
  const depth = r();
  const near = 1.5 - depth;
  return {
    x: -0.1 * env.w + r() * env.w * 1.3,
    y: anywhere ? r() * env.h : -r() * 80,
    vx: BASE_WIND[fall],
    vy: fall === "drizzle" ? 520 + r() * 220 : 900 + r() * 450,
    depth,
    len: (fall === "drizzle" ? 7 + r() * 6 : 14 + r() * 16) * near * 0.8,
    alpha: (0.16 + r() * 0.26) * (1.15 - 0.6 * depth),
  };
}

function newFlake(env: Env, anywhere: boolean): Flake {
  const r = env.rand;
  const depth = r();
  return {
    x: -0.05 * env.w + r() * env.w * 1.1,
    y: anywhere ? r() * env.h : -r() * 40,
    vx: BASE_WIND.snow,
    vy: (40 + r() * 55) * (1.3 - depth * 0.5),
    r: (1 + r() * 2.4) * (1.35 - depth * 0.6),
    depth,
    phase: r() * Math.PI * 2,
    alpha: 0.55 + r() * 0.4,
  };
}

export function makeWeather(fall: Fall, count: number, env: Env): Weather {
  return {
    fall,
    drops: fall === "snow" ? [] : Array.from({ length: count }, () => newDrop(fall, env, true)),
    flakes: fall === "snow" ? Array.from({ length: count }, () => newFlake(env, true)) : [],
    bits: [],
    ripples: [],
    settled: [],
    hits: 0,
    settledTotal: 0,
    shakes: 0,
    t: 0,
    clock: 0,
    flash: 0,
    nextFlash: 3 + env.rand() * 3,
    shakeAt: null,
    shakeStart: null,
  };
}

function splash(wx: Weather, x: number, y: number, n: number, env: Env) {
  for (let i = 0; i < n && wx.bits.length < MAX_BITS; i++) {
    wx.bits.push({ x, y, vx: (env.rand() * 2 - 1) * 60, vy: -(80 + env.rand() * 80), life: 0.3, r: 0.6 + env.rand() * 0.6 });
  }
}

/**
 * Advances the weather by `dt` seconds (capped at 0.25); the storm's clock advances by `clockDt`,
 * the real time since the last frame, so lightning comes every 8–15 real seconds however slow the screen.
 */
export function stepWeather(wx: Weather, dt: number, env: Env, clockDt = dt): void {
  let left = Math.min(Math.max(dt, 0), 0.25);
  while (left > 1e-9) {
    const h = Math.min(SUBSTEP, left);
    left -= h;
    wx.t += h;
    sub(wx, h, env);
  }
  if (wx.fall === "storm") storm(wx, Math.min(Math.max(clockDt, 0), 2), env);
}

function storm(wx: Weather, h: number, env: Env) {
  wx.clock += h;
  wx.nextFlash -= h;
  if (wx.nextFlash <= 0) {
    wx.flash = 0.3;
    wx.nextFlash = 8 + env.rand() * 7;
    wx.shakeAt = wx.clock + 0.5 + env.rand() * 1.5; // thunder travels slower than light
  }
  wx.flash = Math.max(0, wx.flash - h * 0.9);
  if (wx.shakeAt !== null && wx.clock >= wx.shakeAt) {
    wx.shakeAt = null;
    wx.shakeStart = wx.clock;
    wx.shakes++;
  }
}

function sub(wx: Weather, h: number, env: Env) {
  const wind = BASE_WIND[wx.fall] + env.wind;
  for (let i = 0; i < wx.drops.length; i++) {
    const d = wx.drops[i]!;
    const u = umbrella(d.x, d.y, env.pointer, 16000);
    d.vx += (u.ax + (wind - d.vx) * 4) * h;
    d.x += d.vx * h;
    d.y += (d.vy + u.ay) * h;
    const l = landing(env, d.x, d.y, d.depth);
    if (l.at === "fall") continue;
    if (l.at === "hit") {
      wx.hits++;
      splash(wx, d.x, d.y, 2 + Math.floor(env.rand() * 3), env);
      if (l.kind === GROUND) {
        if (wx.ripples.length >= MAX_RIPPLES) wx.ripples.shift();
        wx.ripples.push({ x: d.x, y: d.y, age: 0, life: 0.6, squash: 0.15 + 0.25 * (1 - l.depth), size: 0.4 + 0.8 * (1 - l.depth) });
      }
    }
    wx.drops[i] = newDrop(wx.fall, env, false);
  }

  for (let i = 0; i < wx.flakes.length; i++) {
    const f = wx.flakes[i]!;
    const u = umbrella(f.x, f.y, env.pointer, 1800);
    f.vx += (u.ax + (wind + Math.sin(wx.t * 1.3 + f.phase) * 22 - f.vx) * 2) * h;
    f.x += f.vx * h;
    f.y += (f.vy + u.ay) * h;
    const l = landing(env, f.x, f.y, f.depth);
    if (l.at === "fall") continue;
    if (l.at === "hit" && l.up > 0.5) {
      if (wx.settled.length >= MAX_SETTLED) wx.settled.shift();
      wx.settled.push({ x: f.x, y: f.y, r: f.r * 0.9, age: 0, melt: env.daylight ? 20 + env.rand() * 40 : 180 + env.rand() * 120 });
      wx.settledTotal++;
    }
    wx.flakes[i] = newFlake(env, false);
  }

  for (const b of wx.bits) {
    b.vy += GRAVITY * h;
    b.x += b.vx * h;
    b.y += b.vy * h;
    b.life -= h;
  }
  if (wx.bits.some((b) => b.life <= 0)) wx.bits = wx.bits.filter((b) => b.life > 0);
  for (const r of wx.ripples) r.age += h;
  if (wx.ripples.some((r) => r.age >= r.life)) wx.ripples = wx.ripples.filter((r) => r.age < r.life);
  for (const s of wx.settled) s.age += h;
  if (wx.settled.length && wx.settled[0]!.age >= wx.settled[0]!.melt) wx.settled = wx.settled.filter((s) => s.age < s.melt);

}

/** The thunder's shudder `since` seconds after it starts: a few pixels, dying away; null once it's over. */
export function thunderShake(since: number): { x: number; y: number } | null {
  if (since < 0 || since > 0.8) return null;
  const k = Math.exp(-since / 0.25);
  return { x: 3 * k * Math.sin(2 * Math.PI * 14 * since), y: 1.5 * k * Math.sin(2 * Math.PI * 11 * since + 1) };
}

/** A ripple's ring at its age: radius across (px) and how much it's squashed by distance; alpha. */
export function rippleShape(r: Ripple): { rx: number; ry: number; alpha: number } {
  const rx = (1 + 60 * r.age) * r.size;
  return { rx, ry: rx * r.squash, alpha: 0.5 * (1 - r.age / r.life) };
}

/** A settled flake's size and alpha as it melts. */
export function meltShape(s: Settled): { r: number; alpha: number } {
  const left = 1 - s.age / s.melt;
  return { r: s.r * (0.5 + 0.5 * left), alpha: Math.min(1, left * 3) * 0.9 };
}
