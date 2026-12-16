import { landing, type Bit, type Env, type Pointer } from "./weather";
import { LEAF, surfaceAt, type SurfaceMap } from "./surface";

/**
 * The hero's living things (drawn by components/fx/hero-life.tsx): fireflies that wander, blink and
 * gather round the pointer like a lantern; pollen that puffs from the flower when it blooms and
 * drifts off; a bee that flies in to visit the open flower; dew that forms on leaf tops at dawn,
 * slides downhill and drips. Pure numbers in the canvas's pixels and seconds, in fixed sub-steps.
 */
const SUBSTEP = 1 / 60;
const steps = (dt: number, f: (h: number) => void) => {
  let left = Math.min(Math.max(dt, 0), 0.25);
  while (left > 1e-9) {
    const h = Math.min(SUBSTEP, left);
    left -= h;
    f(h);
  }
};

// ───────────── Fireflies ─────────────
export interface Firefly { x: number; y: number; vx: number; vy: number; heading: number; seed: number; clock: number; dark: number; glow: number }
export interface FireflyEnv { w: number; h: number; pointer: Pointer | null; pointerSpeed: number; wind: number; t: number; rand: () => number }

export const LANTERN_RADIUS = 260;
const ON = 0.6;

export function bounds(w: number, h: number) {
  return { x0: 0.04 * w, x1: 0.96 * w, y0: 0.3 * h, y1: 0.92 * h };
}

export function makeFireflies(n: number, w: number, h: number, rand: () => number): Firefly[] {
  const b = bounds(w, h);
  return Array.from({ length: n }, () => ({
    x: b.x0 + rand() * (b.x1 - b.x0),
    y: b.y0 + rand() * (b.y1 - b.y0),
    vx: 0,
    vy: 0,
    heading: rand() * Math.PI * 2,
    seed: rand() * 100,
    clock: rand() * 2,
    dark: 1 + rand() * 2,
    glow: 0,
  }));
}

export function stepFireflies(list: Firefly[], dt: number, env: FireflyEnv): void {
  const b = bounds(env.w, env.h);
  let t = env.t;
  steps(dt, (h) => {
    t += h;
    for (const f of list) {
      f.heading += (Math.sin(t * 0.7 + f.seed) * 0.9 + (env.rand() - 0.5) * 1.5) * h;
      let dx = Math.cos(f.heading) * 24;
      let dy = Math.sin(f.heading) * 24 * 0.6;
      let near = false;
      if (env.pointer) {
        const px = env.pointer.x - f.x;
        const py = env.pointer.y - f.y;
        const d = Math.hypot(px, py);
        if (d < LANTERN_RADIUS) {
          near = true;
          if (env.pointerSpeed > 1500) {
            // Startled: scatter.
            f.vx -= (px / (d || 1)) * 2200 * h;
            f.vy -= (py / (d || 1)) * 2200 * h;
          } else {
            // Circle the lantern.
            const a = t * 1.3 + f.seed;
            const tx = env.pointer.x + Math.cos(a) * 40 - f.x;
            const ty = env.pointer.y + Math.sin(a) * 24 - f.y;
            const td = Math.hypot(tx, ty) || 1;
            const speed = Math.min(90, td * 2);
            dx = (tx / td) * speed;
            dy = (ty / td) * speed;
          }
        }
      }
      const pull = near ? 2.5 : 1.2;
      f.vx += (dx + env.wind * 0.3 - f.vx) * Math.min(1, pull * h);
      f.vy += (dy - f.vy) * Math.min(1, pull * h);
      // Soft walls keep them over the clover.
      if (f.x < b.x0) f.vx += (b.x0 - f.x) * 4 * h;
      if (f.x > b.x1) f.vx -= (f.x - b.x1) * 4 * h;
      if (f.y < b.y0) f.vy += (b.y0 - f.y) * 4 * h;
      if (f.y > b.y1) f.vy -= (f.y - b.y1) * 4 * h;
      f.x += f.vx * h;
      f.y += f.vy * h;
      // Blink: a short glow, then dark for a while (steadier near the lantern).
      f.clock += h;
      if (f.clock > ON + f.dark) {
        f.clock = 0;
        f.dark = 0.8 + env.rand() * 1.6;
      }
      const on = f.clock < ON ? Math.sin((f.clock / ON) * Math.PI) : 0;
      f.glow = near ? Math.max(on, 0.55) : on;
    }
  });
}

// ───────────── Pollen ─────────────
export interface Grain { x: number; y: number; vx: number; vy: number; life: number; max: number; r: number }

export function puff(origin: { x: number; y: number }, n: number, rand: () => number): Grain[] {
  return Array.from({ length: n }, () => {
    const a = -Math.PI * (0.05 + rand() * 0.9);
    const speed = 20 + rand() * 40;
    const max = 4 + rand() * 2;
    return { x: origin.x + (rand() - 0.5) * 10, y: origin.y + (rand() - 0.5) * 8, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, life: max, max, r: 1 + rand() * 0.8 };
  });
}

/** Moves the grains on the breeze (jiggle, drag, a little lift, the wind); returns the ones still alive. */
export function stepPollen(list: Grain[], dt: number, env: { wind: number; rand: () => number }): Grain[] {
  steps(dt, (h) => {
    for (const g of list) {
      g.vx += ((env.rand() - 0.5) * 240 + (12 + env.wind * 0.5 - g.vx) * 1.5) * h;
      g.vy += ((env.rand() - 0.5) * 240 - 8 - g.vy * 1.5) * h;
      g.x += g.vx * h;
      g.y += g.vy * h;
      g.life -= h;
    }
  });
  return list.filter((g) => g.life > 0);
}

// ───────────── The bee ─────────────
export interface Bee { x: number; y: number; vx: number; vy: number; mode: "arriving" | "visiting" | "leaving"; spot: { x: number; y: number }; spotLeft: number; stayLeft: number; t: number; arrived: boolean }
export interface Flower { x: number; y: number; r: number }

function spotOn(flower: Flower, rand: () => number) {
  const a = Math.PI + rand() * Math.PI; // the upper half of the head
  const d = flower.r * (0.3 + rand() * 0.5);
  return { x: flower.x + Math.cos(a) * d, y: flower.y + Math.sin(a) * d * 0.7 - flower.r * 0.15 };
}

export function makeBee(flower: Flower, w: number, h: number, rand: () => number): Bee {
  return {
    x: w + 40,
    y: flower.y - h * 0.08 + rand() * h * 0.1,
    vx: -120,
    vy: 0,
    mode: "arriving",
    spot: spotOn(flower, rand),
    spotLeft: 0,
    stayLeft: 8 + rand() * 4,
    t: 0,
    arrived: false,
  };
}

/** Flies the bee; returns null once it has left the picture. */
export function stepBee(bee: Bee, dt: number, env: { w: number; h: number; flower: Flower; open: boolean; pointer: Pointer | null; rand: () => number }): Bee | null {
  let gone = false;
  steps(dt, (h) => {
    if (gone) return;
    bee.t += h;
    if (bee.arrived) bee.stayLeft -= h;
    if (bee.mode !== "leaving" && (!env.open || bee.stayLeft <= 0)) bee.mode = "leaving";
    const target = bee.mode === "leaving" ? { x: env.w + 80, y: env.flower.y - env.h * 0.25 } : bee.spot;
    // A buzz: the target jitters fast.
    const tx = target.x + Math.sin(bee.t * 23) * 3 - bee.x;
    const ty = target.y + Math.cos(bee.t * 29) * 2.5 - bee.y;
    const d = Math.hypot(tx, ty) || 1;
    const speed = Math.min(240, d * 3);
    bee.vx += ((tx / d) * speed - bee.vx) * Math.min(1, 6 * h);
    bee.vy += ((ty / d) * speed - bee.vy) * Math.min(1, 6 * h);
    if (env.pointer) {
      // Dodge the pointer.
      const px = bee.x - env.pointer.x;
      const py = bee.y - env.pointer.y;
      const pd = Math.hypot(px, py);
      if (pd < 60 && pd > 0.01) {
        bee.vx += (px / pd) * (1 - pd / 60) * 2500 * h;
        bee.vy += (py / pd) * (1 - pd / 60) * 2500 * h;
      }
    }
    bee.x += bee.vx * h;
    bee.y += bee.vy * h;
    if (bee.mode === "arriving" && Math.hypot(bee.spot.x - bee.x, bee.spot.y - bee.y) < 6) {
      bee.mode = "visiting";
      bee.arrived = true;
      bee.spotLeft = 0.8 + env.rand() * 0.8;
    } else if (bee.mode === "visiting") {
      bee.spotLeft -= h;
      if (bee.spotLeft <= 0) {
        bee.spot = spotOn(env.flower, env.rand);
        bee.mode = "arriving";
      }
    } else if (bee.mode === "leaving" && (bee.x > env.w + 40 || bee.y < -40)) {
      gone = true;
    }
  });
  return gone ? null : bee;
}

// ───────────── Dew ─────────────
export interface Dew { x: number; y: number; r: number; full: number; grow: number; mode: "forming" | "sliding" | "falling"; vx: number; vy: number; depth: number; fell: number }

/** A new drop on a leaf top facing up (toward the right of the picture, where the clover is), or null. */
export function spawnDew(map: SurfaceMap, w: number, h: number, rand: () => number): Dew | null {
  for (let tries = 0; tries < 30; tries++) {
    const x = (0.45 + rand() * 0.55) * w;
    const y = (0.35 + rand() * 0.6) * h;
    const s = surfaceAt(map, x / w, y / h);
    if (s && s.kind === LEAF && s.up >= 0.55) {
      return { x, y, r: 0.6, full: 2.4 + rand() * 1.6, grow: 4 + rand() * 4, mode: "forming", vx: 0, vy: 0, depth: s.depth, fell: 0 };
    }
  }
  return null;
}

/** Forms, slides and drips the dew; returns the drops still alive and where any landed (for splashes). */
export function stepDew(list: Dew[], dt: number, env: Env): { dew: Dew[]; landed: { x: number; y: number }[] } {
  const landed: { x: number; y: number }[] = [];
  const out = new Set<Dew>();
  steps(dt, (h) => {
    for (const d of list) {
      if (out.has(d) || !env.map) continue;
      if (d.mode === "forming") {
        d.r = Math.min(d.full, d.r + (d.full / d.grow) * h);
        if (d.r >= d.full) d.mode = "sliding";
        continue;
      }
      if (d.mode === "sliding") {
        const s = surfaceAt(env.map, d.x / env.w, d.y / env.h);
        if (!s || s.kind !== LEAF) {
          d.mode = "falling";
          continue;
        }
        const len = Math.hypot(s.tilt, 1);
        const a = 60 * (1 - s.up * 0.6);
        d.vx += (s.tilt / len) * a * h;
        d.vy += (1 / len) * a * h;
        d.vx *= 1 - 1.5 * h;
        d.vy *= 1 - 1.5 * h;
        d.x += d.vx * h;
        d.y += d.vy * h;
        continue;
      }
      d.vy += 900 * h;
      d.x += d.vx * h;
      d.y += d.vy * h;
      d.fell += d.vy * h;
      if (d.fell < 4) continue;
      const l = landing(env, d.x, d.y, Math.min(1, d.depth + 0.02));
      if (l.at === "fall") continue;
      if (l.at === "hit") landed.push({ x: d.x, y: d.y });
      out.add(d);
    }
  });
  return { dew: list.filter((d) => !out.has(d)), landed };
}

/** A splash of a few droplets (shared with the rain's). */
export function dewSplash(x: number, y: number, rand: () => number): Bit[] {
  return Array.from({ length: 3 }, () => ({ x, y, vx: (rand() * 2 - 1) * 40, vy: -(60 + rand() * 60), life: 0.3, r: 0.6 }));
}
