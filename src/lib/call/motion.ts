/**
 * The two moving parts of a call that carry meaning: a reaction floating up so everyone sees it, and
 * the ring that follows a speaker's voice. Pure numbers, seconds and pixels.
 */
export interface SpringState { x: number; v: number }

const SUBSTEP = 1 / 120;

/** A damped spring stepped by `dt` seconds (small sub-steps, so slow frames stay steady). */
export function stepSpringWith(s: SpringState, target: number, dt: number, stiffness: number, ratio: number): SpringState {
  const damping = 2 * ratio * Math.sqrt(stiffness);
  let { x, v } = s;
  const total = Math.min(Math.max(dt, 0), 0.5);
  const steps = Math.max(1, Math.ceil(total / SUBSTEP));
  const h = total / steps;
  for (let i = 0; i < steps; i++) {
    v += (stiffness * (target - x) - damping * v) * h;
    x += v * h;
  }
  return { x, v };
}

/** A floating reaction: buoyant, with air drag and a sway; fades over its last 0.8 s. */
export interface Float { x: number; y: number; vx: number; vy: number; age: number; life: number; phase: number }

export function makeFloat(x: number, y: number, rand: () => number = Math.random): Float {
  return { x, y, vx: 0, vy: -(110 + rand() * 50), age: 0, life: 3.2, phase: rand() * Math.PI * 2 };
}

/** Moves a float by `dt` seconds; returns where to draw it (sideways sway, opacity, scale) or null once it's gone. */
export function stepFloat(f: Float, dt: number): { x: number; y: number; alpha: number; scale: number } | null {
  const h = Math.min(Math.max(dt, 0), 0.25);
  f.age += h;
  if (f.age >= f.life) return null;
  f.vy += (-40 - f.vy * 0.35) * h; // a little lift, a little drag
  f.vx -= f.vx * 1.4 * h;
  f.x += f.vx * h;
  f.y += f.vy * h;
  const sway = Math.sin(f.age * 3.1 + f.phase) * 14 * Math.min(1, f.age * 2);
  const alpha = Math.min(1, f.age / 0.15, (f.life - f.age) / 0.8);
  const scale = 0.6 + 0.4 * Math.min(1, f.age / 0.25) + Math.max(0, 0.15 - f.age) * 0.8;
  return { x: f.x + sway, y: f.y, alpha, scale };
}

/** Reactions that meet push each other apart like balloons, and stay between the call's sides. */
export function bumpFloats(list: Float[], dt: number, width: number, size = 46) {
  const h = Math.min(Math.max(dt, 0), 0.05);
  for (let i = 0; i < list.length; i++) {
    const a = list[i]!;
    for (let k = i + 1; k < list.length; k++) {
      const b = list[k]!;
      const dx = b.x - a.x || 0.01, dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      if (d >= size) continue;
      const push = (size - d) * 34 * h;
      a.vx -= (dx / d) * push; b.vx += (dx / d) * push;
      a.vy -= (dy / d) * push; b.vy += (dy / d) * push;
    }
    if (a.x < 20) a.vx += (20 - a.x) * 30 * h;
    if (a.x > width - 60) a.vx -= (a.x - (width - 60)) * 30 * h;
  }
}

/** The tiles' spring as an easing the browser can play: a little past the mark, then settling. */
export function springEasing(stiffness = 190, ratio = 0.62, seconds = 0.6, points = 30): string {
  let s: SpringState = { x: 0, v: 0 };
  const out = ["0"];
  for (let i = 1; i <= points; i++) {
    s = stepSpringWith(s, 1, seconds / points, stiffness, ratio);
    out.push(i === points ? "1" : String(Math.round(s.x * 1000) / 1000));
  }
  return `linear(${out.join(", ")})`;
}
