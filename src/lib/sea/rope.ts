/** A chain of points joined by rods of fixed length (Verlet), held at one end: seaweed and tentacles. */
export interface Rope { x: Float32Array; y: Float32Array; px: Float32Array; py: Float32Array; rod: number }

export function makeRope(x: number, y: number, points: number, rod: number, up: boolean): Rope {
  const r: Rope = { x: new Float32Array(points), y: new Float32Array(points), px: new Float32Array(points), py: new Float32Array(points), rod };
  for (let i = 0; i < points; i++) {
    r.x[i] = r.px[i] = x;
    r.y[i] = r.py[i] = y + (up ? -1 : 1) * i * rod;
  }
  return r;
}

/** Moves the free points under `force` (px/s² for a point), then puts the rods back to length. */
export function stepRope(r: Rope, dt: number, hold: { x: number; y: number }, force: (x: number, y: number, i: number) => readonly [number, number], drag = 0.93) {
  const h = Math.min(dt, 1 / 30);
  const n = r.x.length;
  for (let i = 1; i < n; i++) {
    const [ax, ay] = force(r.x[i]!, r.y[i]!, i);
    const vx = (r.x[i]! - r.px[i]!) * drag, vy = (r.y[i]! - r.py[i]!) * drag;
    r.px[i] = r.x[i]!;
    r.py[i] = r.y[i]!;
    r.x[i]! += vx + ax * h * h;
    r.y[i]! += vy + ay * h * h;
  }
  for (let pass = 0; pass < 6; pass++) {
    r.x[0] = hold.x;
    r.y[0] = hold.y;
    for (let i = 1; i < n; i++) {
      const dx = r.x[i]! - r.x[i - 1]!, dy = r.y[i]! - r.y[i - 1]!;
      const d = Math.hypot(dx, dy) || 1e-6;
      const off = (d - r.rod) / d;
      const share = i === 1 ? 1 : 0.5;
      r.x[i]! -= dx * off * share;
      r.y[i]! -= dy * off * share;
      if (i > 1) {
        r.x[i - 1]! += dx * off * 0.5;
        r.y[i - 1]! += dy * off * 0.5;
      }
    }
  }
}

/** Moves the whole chain (the page scrolled). */
export function shiftRope(r: Rope, dx: number, dy: number) {
  for (let i = 0; i < r.x.length; i++) {
    r.x[i]! += dx; r.px[i]! += dx;
    r.y[i]! += dy; r.py[i]! += dy;
  }
}
