/**
 * The page's blocks as floating things. Each one hangs on springs from the place the layout gave it:
 * waves rock it, scrolling makes it lag, a pointer tips it, and it always comes to rest exactly where it
 * belongs. Pixels, degrees and seconds.
 */
export interface Spring { x: number; v: number }
const SUBSTEP = 1 / 120;

export const steps = (dt: number, f: (h: number) => void, max = 0.1) => {
  let left = Math.min(Math.max(dt, 0), max);
  while (left > 1e-6) {
    const h = Math.min(SUBSTEP, left);
    left -= h;
    f(h);
  }
};

/** A damped spring: `rate` is how fast it swings (radians a second), `ratio` how damped it is (1 doesn't overshoot). */
export function spring(s: Spring, target: number, dt: number, rate: number, ratio: number) {
  steps(dt, (h) => {
    s.v += ((target - s.x) * rate * rate - 2 * ratio * rate * s.v) * h;
    s.x += s.v * h;
  });
}
export const atRest = (s: Spring, target = 0, close = 0.02) => Math.abs(s.x - target) < close && Math.abs(s.v) < close * 12;

export interface Afloat {
  x: Spring; y: Spring; turn: Spring; tipX: Spring; tipY: Spring; glow: Spring;
  /** Big blocks and forms barely move, and never turn: people read and type in them. */
  heavy: boolean;
  /** Bigger blocks swing slower. */
  rate: number;
}
const still = (): Spring => ({ x: 0, v: 0 });

export function makeAfloat(width: number, height: number, heavy: boolean): Afloat {
  const size = Math.sqrt(Math.max(1, width * height));
  return { x: still(), y: still(), turn: still(), tipX: still(), tipY: still(), glow: still(), heavy, rate: heavy ? 15 : Math.max(6.5, Math.min(11, 2600 / size)) };
}

export interface Forces {
  /** From the water: about -1 … 1 each. */
  push: { x: number; y: number; turn: number };
  /** Scrolling, px a second. */
  scroll: number;
  /** Where the pointer is on the block (-0.5 … 0.5 each way), or null when it's elsewhere. */
  pointer: { x: number; y: number } | null;
  /** How brightly its edge should shine, 0 … 1. */
  glow: number;
}

const clampTo = (s: Spring, most: number) => {
  if (Math.abs(s.x) > most) {
    s.x = Math.sign(s.x) * most;
    s.v *= 0.5;
  }
};

/** Moves a block; returns true while it's still moving. */
export function stepAfloat(b: Afloat, dt: number, f: Forces): boolean {
  const lag = Math.max(-1, Math.min(1, -f.scroll / 2600));
  const reach = b.heavy ? 3 : 14;
  const ratio = b.heavy ? 0.7 : 0.32;
  steps(dt, (h) => {
    const k = b.heavy ? 260 : 1500;
    b.x.v += f.push.x * k * h;
    b.y.v += f.push.y * k * h;
    if (!b.heavy) b.turn.v += f.push.turn * 420 * h;
  });
  spring(b.x, 0, dt, b.rate, ratio);
  spring(b.y, lag * (b.heavy ? 3 : 12), dt, b.rate, ratio);
  spring(b.turn, 0, dt, b.rate * 0.9, 0.24);
  const tip = b.heavy ? null : f.pointer;
  spring(b.tipX, tip ? -tip.y * 9 : 0, dt, 10, 0.42);
  spring(b.tipY, tip ? tip.x * 11 : 0, dt, 10, 0.42);
  spring(b.glow, f.glow, dt, f.glow > b.glow.x ? 14 : 5, 1);
  clampTo(b.x, reach);
  clampTo(b.y, reach);
  clampTo(b.turn, b.heavy ? 0 : 3);
  const moving = Math.abs(lag) > 0.004 || !!tip || f.glow > 0.01 || ![b.x, b.y, b.turn, b.tipX, b.tipY].every((s) => atRest(s)) || b.glow.x > 0.01;
  if (!moving) for (const s of [b.x, b.y, b.turn, b.tipX, b.tipY, b.glow]) s.x = s.v = 0;
  return moving;
}

/** Something hung from its top edge that swings when it's knocked (the booking ticket); a pointer on it steadies it. */
export function stepPendulum(p: Spring, dt: number, steady = false) {
  spring(p, 0, dt, 5.4, steady ? 0.8 : 0.16);
}

/** One letter of the big title: it bobs in place, is shoved by a pointer going past, and spins back upright. */
export interface Letter { x: Spring; y: Spring; turn: Spring; wait: number }
export const makeLetter = (i: number): Letter => ({ x: still(), y: still(), turn: still(), wait: 0.25 + i * 0.05 });

export function stepLetter(l: Letter, dt: number, shove: { x: number; y: number } | null) {
  if (l.wait > 0) {
    l.wait -= dt;
    if (l.wait <= 0) {
      l.y.v -= 430; // the hop that runs along the title when the page opens
      l.turn.v += 90;
    }
  }
  if (shove) {
    l.x.v += shove.x * dt;
    l.y.v += shove.y * dt;
    l.turn.v += shove.x * dt * 0.35;
  }
  spring(l.x, 0, dt, 9, 0.28);
  spring(l.y, 0, dt, 10, 0.3);
  spring(l.turn, 0, dt, 8, 0.24);
  l.turn.x = Math.max(-200, Math.min(200, l.turn.x));
}
