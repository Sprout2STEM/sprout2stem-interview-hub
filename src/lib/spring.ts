// A damped spring for the Hub's physical motion (tilting cards, the magnetic button).
// Stiffness 170 with a damping ratio of about 0.62 overshoots by roughly 8%, matching the cinema
// skill's pop-ins ("past the target by 5 to 10 percent, then settle"). Stepped in small sub-steps,
// so it keeps real time even when frames are slow (a long frame counts as at most half a second).

export interface SpringState { x: number; v: number }

const STIFFNESS = 170;
const SUBSTEP = 1 / 120;

export function stepSpring(s: SpringState, target: number, dt: number): SpringState {
  return stepSpringWith(s, target, dt, STIFFNESS, 0.62);
}

/** The same spring with its own stiffness and damping ratio (below 1 it overshoots; lower wobbles longer). */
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

export function settled(s: SpringState, target: number, epsilon = 0.01): boolean {
  return Math.abs(s.x - target) < epsilon && Math.abs(s.v) < epsilon * 10;
}
