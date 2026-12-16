import type { Phase } from "@/lib/sky/rules";
import { stepSpringWith, type SpringState } from "@/lib/spring";

/**
 * The sun and moon arc (components/fx/hero-life.tsx draws it): when the hero's time of day changes, a
 * sun (dawn, day, golden hour) or moon (dusk, night) travels along an arc through the clear sky
 * between the headline and the clock chip, from the old time's place to the new one; if the body
 * changes, the old one sets on the right while the new one rises on the left. Then it fades (the
 * renders have no sun or moon of their own). Positions are fractions of the 16:9 picture.
 */
export type Body = "sun" | "moon";

export const SPOTS: Record<Phase, { body: Body; u: number }> = {
  dawn: { body: "sun", u: 0.12 },
  day: { body: "sun", u: 0.5 },
  golden: { body: "sun", u: 0.86 },
  dusk: { body: "moon", u: 0.12 }, // the sun has set; the moon is rising
  night: { body: "moon", u: 0.5 },
};

/** The horizon in the renders (fraction down the picture); bodies are only drawn above it. */
export const HORIZON = 0.205;

/** A point on the arc: u = 0 rising on the left … 1 setting on the right. */
export function arcPoint(u: number): { x: number; y: number } {
  const c = Math.max(-0.12, Math.min(1.12, u));
  return { x: 0.45 + 0.3 * c, y: 0.215 - 0.15 * Math.sin(Math.PI * c) };
}

export interface ArcBody { body: Body; s: SpringState; target: number }
export interface Arc { bodies: ArcBody[]; t: number }

export const ARC_SECONDS = 2.6;

export function startArc(from: Phase, to: Phase): Arc {
  const a = SPOTS[from];
  const b = SPOTS[to];
  if (a.body === b.body) return { bodies: [{ body: b.body, s: { x: a.u, v: 0 }, target: b.u }], t: 0 };
  return {
    bodies: [
      { body: a.body, s: { x: a.u, v: 0 }, target: 1.1 },
      { body: b.body, s: { x: -0.1, v: 0 }, target: b.u },
    ],
    t: 0,
  };
}

/** Moves the bodies along the arc on a soft spring; returns false when the arc is over. */
export function stepArc(arc: Arc, dt: number): boolean {
  arc.t += dt;
  for (const b of arc.bodies) b.s = stepSpringWith(b.s, b.target, dt, 9, 0.85);
  return arc.t < ARC_SECONDS;
}

/** How visible the bodies are: in over 0.3 s, out over the last 0.8 s. */
export function arcAlpha(arc: Arc): number {
  return Math.max(0, Math.min(1, arc.t / 0.3, (ARC_SECONDS - arc.t) / 0.8));
}
