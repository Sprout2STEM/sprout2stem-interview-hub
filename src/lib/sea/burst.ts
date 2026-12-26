import type { Box } from "./ripple";

/**
 * Short bursts drawn over the page: bubbles off a pressed button, sparks, and clover confetti when
 * something good happens. Confetti falls, flutters, lands on the tops of the blocks and fades. Pixels
 * and seconds.
 */
export type BitKind = "bubble" | "spark" | "clover" | "square" | "drop";
export interface Bit { kind: BitKind; x: number; y: number; vx: number; vy: number; angle: number; spin: number; size: number; tone: number; age: number; life: number; resting: boolean; seed: number; from: number }

const TAU = Math.PI * 2;

export function burst(kind: "press" | "tick" | "splash" | "celebrate", x: number, y: number, rand: () => number, spread = 0): Bit[] {
  const n = { press: 9, tick: 7, splash: 12, celebrate: 74 }[kind];
  return Array.from({ length: n }, (_, i): Bit => {
    const base = { x: x + (rand() - 0.5) * spread, y, angle: rand() * TAU, spin: (rand() - 0.5) * 10, tone: Math.floor(rand() * 5), age: 0, resting: false, seed: rand() * TAU, from: y };
    if (kind === "celebrate") {
      const a = -Math.PI / 2 + (rand() - 0.5) * 1.9;
      const v = 380 + rand() * 520;
      return { ...base, kind: i % 3 === 0 ? "clover" : i % 7 === 0 ? "bubble" : "square", vx: Math.cos(a) * v, vy: Math.sin(a) * v, size: 5 + rand() * 6, life: 4.6 + rand() * 1.4 };
    }
    if (kind === "splash") {
      const a = -Math.PI / 2 + (rand() - 0.5) * 1.6;
      const v = 90 + rand() * 210;
      return { ...base, kind: "drop", vx: Math.cos(a) * v, vy: Math.sin(a) * v, size: 2 + rand() * 3, life: 1.1 };
    }
    const a = rand() * TAU, v = 50 + rand() * (kind === "press" ? 150 : 110);
    return { ...base, kind: i % 3 === 0 ? "spark" : "bubble", vx: Math.cos(a) * v, vy: Math.sin(a) * v - 30, size: 3 + rand() * 5, life: 0.65 + rand() * 0.5 };
  });
}

/** Moves the bits; returns the ones still showing. `ledges` are the blocks they can land on. */
export function stepBits(list: Bit[], dt: number, w: number, h: number, ledges: readonly Box[]): Bit[] {
  const step = Math.min(dt, 1 / 30);
  return list.filter((b) => {
    b.age += step;
    if (b.age >= b.life) return false;
    if (b.resting) return true;
    const paper = b.kind === "clover" || b.kind === "square";
    if (paper) {
      b.vy += 760 * step;
      // Flat things fall slowly and slip from side to side.
      const flat = 0.5 + 0.5 * Math.abs(Math.cos(b.angle));
      b.vx += (Math.sin(b.age * 5 + b.seed) * 260 * flat - b.vx * 1.6) * step;
      b.vy -= b.vy * (1 + 3.4 * flat * (b.vy > 0 ? 1 : 0.35)) * step;
    } else if (b.kind === "bubble") {
      b.vx -= b.vx * 3.6 * step;
      b.vy += (-70 - b.vy * 3.2) * step;
    } else if (b.kind === "spark") {
      b.vx -= b.vx * 5 * step;
      b.vy -= b.vy * 5 * step;
    } else {
      b.vy += 900 * step;
      if (b.vy > 0 && b.y > b.from) return false; // a drop is gone once it's back in the water
    }
    const before = b.y;
    b.x += b.vx * step;
    b.y += b.vy * step;
    b.angle += b.spin * step;
    if (paper && b.vy > 0) {
      for (const s of ledges) {
        if (b.x < s.left || b.x > s.right || before > s.top + 1 || b.y < s.top) continue;
        b.y = s.top;
        if (b.vy > 130) {
          b.vy *= -0.32;
          b.spin *= 0.6;
        } else {
          b.resting = true;
          b.vx = b.vy = 0;
          b.life = Math.min(b.life, b.age + 2.2);
        }
        break;
      }
    }
    return b.y < h + 30 && b.x > -30 && b.x < w + 30;
  });
}

/** 1 while it shows, falling to 0 as it goes. */
export const fade = (b: Bit) => Math.min(1, (b.life - b.age) / (b.kind === "clover" || b.kind === "square" ? 0.7 : 0.28));
