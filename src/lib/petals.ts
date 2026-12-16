/**
 * The petal burst's physics (components/fx/petals.tsx): petals thrown up in a fan, then pulled down
 * by gravity against air drag (so they reach a gentle top speed instead of plummeting), swaying
 * side to side as they fall, spinning and flipping, and bouncing lower each time they land until
 * they rest on the floor. Pure numbers, stepped in small fixed sub-steps so it behaves the same at
 * any frame rate; pixels and seconds.
 */
export interface Petal {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Turn in the picture plane, and the flip that makes a petal look like it's tumbling. */
  angle: number;
  spin: number;
  flip: number;
  flipRate: number;
  size: number;
  phase: number;
  /** 0–2 for amber petals, -1 for a green leaf, -2 for a clover leaf (flutters like paper). */
  tone: number;
  resting: boolean;
}

const GRAVITY = 1100;
const DRAG = 2.4; // top speed GRAVITY / DRAG ≈ 460 px/s
const SWAY = 420;
const BOUNCE = 0.36;
const FRICTION = 0.7;
const REST_SPEED = 40;
const SUBSTEP = 1 / 120;

export function spawnPetals(count: number, origin: { x: number; y: number }, rand: () => number = Math.random): Petal[] {
  return Array.from({ length: count }, (_, i) => {
    const heading = -Math.PI / 2 + (rand() * 2 - 1) * 1.05; // a fan about 60° either side of straight up
    const speed = 460 + rand() * 520;
    return {
      x: origin.x + (rand() - 0.5) * 16,
      y: origin.y + (rand() - 0.5) * 10,
      vx: Math.cos(heading) * speed,
      vy: Math.sin(heading) * speed,
      angle: rand() * Math.PI * 2,
      spin: (rand() * 2 - 1) * 7,
      flip: rand() * Math.PI,
      flipRate: 4 + rand() * 6,
      size: 5 + rand() * 5,
      phase: rand() * Math.PI * 2,
      tone: i % 4 === 3 ? -1 : Math.floor(rand() * 3),
      resting: false,
    };
  });
}

/** Advances every petal by `dt` seconds (capped at 0.1) to time `t`, landing them on `floor`. */
export function stepPetals(petals: Petal[], dt: number, floor: number, t: number): void {
  let left = Math.min(Math.max(dt, 0), 0.1);
  let time = t - left;
  while (left > 1e-9) {
    const h = Math.min(SUBSTEP, left);
    left -= h;
    time += h;
    for (const p of petals) {
      if (p.resting) continue;
      // A clover leaf is flat and light: more drag, and it glides side to side as it falls.
      const clover = p.tone === -2;
      const drag = clover ? 3.8 : DRAG;
      const sway = Math.sin(time * (clover ? 3.2 : 5) + p.phase) * (clover ? 760 : SWAY);
      p.vx += (sway - drag * p.vx) * h;
      p.vy += (GRAVITY - drag * p.vy) * h;
      p.x += p.vx * h;
      p.y += p.vy * h;
      p.angle += p.spin * h;
      p.flip += p.flipRate * h;
      if (p.y >= floor) {
        p.y = floor;
        if (p.vy > 0) {
          p.vy = -p.vy * BOUNCE;
          p.vx *= FRICTION;
          p.spin *= 0.5;
          p.flipRate *= 0.5;
        }
        if (Math.abs(p.vy) < REST_SPEED) Object.assign(p, { vx: 0, vy: 0, spin: 0, flipRate: 0, resting: true });
      }
    }
  }
}

/** Clover leaves thrown up with the petals (after booking): gentler, and they flutter down like paper. */
export function spawnClover(count: number, origin: { x: number; y: number }, rand: () => number = Math.random): Petal[] {
  return spawnPetals(count, origin, rand).map((p) => ({ ...p, vx: p.vx * 0.6, vy: p.vy * 0.75, tone: -2, size: 7 + rand() * 4, flipRate: 5 + rand() * 5 }));
}
