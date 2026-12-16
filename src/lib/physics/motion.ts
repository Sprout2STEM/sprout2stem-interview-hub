import { stepSpringWith, type SpringState } from "@/lib/spring";

/**
 * Small pieces of physics for the site's moving parts (part 2: the rail, the department cards, page
 * moves): a glide that slows with friction, a rubber band past the ends, a pendulum driven by its
 * pivot's movement, and a spring sampled into a CSS easing curve. Pure numbers, seconds and pixels.
 */

/** A thrown glide: velocity (px/s) after `dt` seconds of friction (per second). */
export function glide(v: number, dt: number, friction = 3.5): number {
  return v * Math.exp(-friction * Math.max(0, dt));
}

/** How far a drag `d` px past an end shows: it gives less and less, never more than `limit`. */
export function rubber(d: number, limit = 140): number {
  const sign = Math.sign(d);
  const a = Math.abs(d);
  return sign * limit * (1 - 1 / ((a / limit) * 0.55 + 1));
}

/** The nearest of `n` evenly spaced stops (0 … 1) to progress `p`, taking the glide's direction into account. */
export function nearestStop(p: number, n: number, velocity = 0): number {
  if (n < 2) return 0;
  const step = 1 / (n - 1);
  const ahead = p + Math.sign(velocity) * Math.min(0.35, Math.abs(velocity) / 4000) * step;
  return Math.max(0, Math.min(1, Math.round(ahead / step) * step));
}

export interface Pendulum { angle: number; speed: number }

/**
 * A pendulum (angle in degrees) hanging from a pivot that accelerates sideways by `pivotAccel` px/s²
 * (the card lags behind, then swings), plus any `impulse` (deg/s) from a push. ω about 0.9 Hz, light damping.
 */
export function stepPendulum(p: Pendulum, dt: number, pivotAccel = 0, impulse = 0, opts: { hz?: number; damping?: number; gain?: number; max?: number } = {}): Pendulum {
  const w = 2 * Math.PI * (opts.hz ?? 0.9);
  const zeta = opts.damping ?? 0.14;
  const gain = opts.gain ?? 0.0025;
  const max = opts.max ?? 6;
  let { angle, speed } = p;
  speed += impulse;
  let left = Math.min(Math.max(dt, 0), 0.25);
  while (left > 1e-9) {
    const h = Math.min(1 / 120, left);
    left -= h;
    speed += (-w * w * angle - 2 * zeta * w * speed - gain * pivotAccel * 57.3 * w * w / 400) * h;
    angle += speed * h;
  }
  return { angle: Math.max(-max, Math.min(max, angle)), speed };
}

export const pendulumAtRest = (p: Pendulum) => Math.abs(p.angle) < 0.02 && Math.abs(p.speed) < 0.2;

/**
 * A spring from 0 to 1 sampled into a CSS `linear()` easing over `seconds` (the page slide-in), so
 * the browser plays the real spring: a little past, then settling.
 */
export function springEasing(stiffness = 170, ratio = 0.62, seconds = 0.56, points = 40): string {
  let s: SpringState = { x: 0, v: 0 };
  const out = ["0"];
  const dt = seconds / points;
  for (let i = 1; i <= points; i++) {
    s = stepSpringWith(s, 1, dt, stiffness, ratio);
    out.push(i === points ? "1" : String(Math.round(s.x * 1000) / 1000));
  }
  return `linear(${out.join(", ")})`;
}

/**
 * A body dropped onto the floor that bounces lower each time (`restitution`: the share of speed it
 * keeps), as a CSS `linear()` easing: 0 is where it was dropped from, 1 the floor. With the height as
 * 1 and the first fall taking 1 unit of time, gravity is 2: it hits the floor at speed 2 and each
 * bounce leaves at that speed times the restitution, rising to its square (0.16 for 0.4).
 */
export function bounceEasing(restitution = 0.4, bounces = 3, points = 60): string {
  const flights = Array.from({ length: bounces }, (_, n) => 2 * restitution ** (n + 1)); // flight time = launch speed (g = 2)
  const total = 1 + flights.reduce((a, b) => a + b, 0);
  const out: string[] = [];
  for (let i = 0; i <= points; i++) {
    let t = (i / points) * total;
    let y = 0; // height above the floor
    if (t <= 1) y = 1 - t * t;
    else {
      t -= 1;
      for (const v of flights) {
        if (t <= v) {
          y = v * t - t * t;
          break;
        }
        t -= v;
      }
    }
    out.push(i === points ? "1" : String(Math.round((1 - y) * 1000) / 1000));
  }
  return `linear(${out.join(", ")})`;
}
