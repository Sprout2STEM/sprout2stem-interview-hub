/**
 * The waterline under the sky: a row of columns on springs, each pulling on its neighbours, over a few
 * slow swells. Things that fall in make it splash, and the boat floats on it. Pixels and seconds; up is
 * negative, as on screen.
 */
export const COLUMN = 6;
const STIFFNESS = 26;
const PULL = 900;
const DRAG = 1.5;
const SUBSTEP = 1 / 120;

export class Waterline {
  y: Float32Array;
  private v: Float32Array;
  t = 0;
  /** Degrees the phone is tipped sideways: the water runs to the low side. */
  tip = 0;

  constructor(readonly width: number, readonly swell: number) {
    const n = Math.max(4, Math.ceil(width / COLUMN) + 1);
    this.y = new Float32Array(n);
    this.v = new Float32Array(n);
  }

  /** Pushes the water at `x` (down if positive), over `reach` pixels each side. */
  splash(x: number, speed: number, reach = 18) {
    const from = Math.max(0, Math.ceil((x - reach) / COLUMN)), to = Math.min(this.y.length - 1, Math.floor((x + reach) / COLUMN));
    for (let i = from; i <= to; i++) {
      const d = Math.abs(i * COLUMN - x) / reach;
      this.v[i]! += speed * (0.5 + 0.5 * Math.cos(Math.PI * Math.min(1, d)));
    }
  }

  step(dt: number) {
    const { y, v } = this;
    const n = y.length;
    let left = Math.min(Math.max(dt, 0), 0.1);
    this.t += left;
    while (left > 1e-6) {
      const h = Math.min(SUBSTEP, left);
      left -= h;
      for (let i = 0; i < n; i++) {
        const a = y[Math.max(0, i - 1)]!, b = y[Math.min(n - 1, i + 1)]!;
        v[i]! += (-STIFFNESS * y[i]! + PULL * (a + b - 2 * y[i]!) - DRAG * v[i]!) * h;
      }
      for (let i = 0; i < n; i++) y[i] = Math.max(-46, Math.min(46, y[i]! + v[i]! * h));
    }
  }

  /** The surface at `x`, compared with calm water. */
  at(x: number): number {
    const f = Math.max(0, Math.min(this.y.length - 1.001, x / COLUMN));
    const i = Math.floor(f);
    const spring = this.y[i]! * (1 - (f - i)) + this.y[i + 1]! * (f - i);
    const t = this.t;
    const swell = Math.sin(x * 0.021 - t * 1.5) * 0.5 + Math.sin(x * 0.047 + t * 1.05) * 0.3 + Math.sin(x * 0.0083 - t * 0.6) * 0.45;
    const lean = Math.max(-14, Math.min(14, (x / this.width - 0.5) * this.tip * 0.9));
    return spring + swell * this.swell - lean;
  }

  /** The steepness at `x` (down to the right is positive). */
  slope(x: number): number {
    return (this.at(x + 8) - this.at(x - 8)) / 16;
  }

  get restless(): number {
    let most = 0;
    for (let i = 0; i < this.v.length; i += 3) most = Math.max(most, Math.abs(this.v[i]!));
    return most;
  }
}

/** The boat: it floats on two points of its hull, tips with the waves, and can be picked up and dropped. */
export interface Hull { x: number; y: number; vx: number; vy: number; angle: number; spin: number; wet: boolean }
const GRAVITY = 1100;
const DRAFT = 7; // how deep it sits in calm water

/**
 * Moves the boat. `x`, `y` are the middle of its hull bottom compared with its mooring at calm water;
 * `mooring` is where that is along the waterline. While `held` (a pointer's place, same units), it
 * follows the pointer on a spring. Returns how hard it hit the water this step (0 if it didn't).
 */
export function stepHull(b: Hull, dt: number, line: Waterline, mooring: number, halfWidth: number, held: { x: number; y: number } | null): number {
  let hit = 0;
  let left = Math.min(Math.max(dt, 0), 0.1);
  while (left > 1e-6) {
    const h = Math.min(SUBSTEP, left);
    left -= h;
    if (held) {
      b.vx += ((held.x - b.x) * 190 - b.vx * 20) * h;
      b.vy += ((held.y - b.y) * 190 - b.vy * 20) * h;
      b.spin += (-b.angle * 60 - b.vx * 0.5 - b.spin * 7) * h;
      b.wet = false;
    } else {
      const at = mooring + b.x;
      const lift = (side: number) => {
        const deep = b.y + Math.sin((b.angle * Math.PI) / 180) * side * halfWidth - (line.at(at + side * halfWidth) - DRAFT);
        return Math.max(0, Math.min(26, deep));
      };
      const l = lift(-1), r = lift(1);
      const wet = l + r > 0;
      if (wet && !b.wet && b.vy > 60) hit = Math.max(hit, b.vy);
      b.wet = wet;
      b.vy += (GRAVITY - ((l + r) * GRAVITY) / (2 * DRAFT)) * h;
      b.spin += ((l - r) * 26 - b.angle * 9) * h;
      // The mooring line pulls gently; the slope of the water pushes.
      b.vx += (-b.x * 3.2 + line.slope(at) * 260) * h;
      const drag = wet ? 5.2 : 0.4;
      b.vx -= b.vx * (wet ? 1.6 : 0.4) * h;
      b.vy -= b.vy * drag * h;
      b.spin -= b.spin * (wet ? 4 : 0.8) * h;
    }
    b.x += b.vx * h;
    b.y += b.vy * h;
    b.angle = Math.max(-48, Math.min(48, b.angle + b.spin * h));
  }
  return hit;
}
