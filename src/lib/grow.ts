/**
 * "Watch it grow" (components/cinema/grow-scene.tsx): the scroll plays a Blender time-lapse of the
 * clover growing from a seed (art/blender/grow.py). The arithmetic lives here, apart, so it can be tested.
 */
export const GROW_FRAMES = 96;

export type Beat = "roots" | "stem" | "leaves" | "bloom";
export const BEATS: readonly Beat[] = ["roots", "stem", "leaves", "bloom"];
/** Where each chapter's caption takes over, in growth (0 a seed … 1 in bloom), following grow.py's timing. */
const STARTS: Record<Beat, number> = { roots: 0.05, stem: 0.3, leaves: 0.47, bloom: 0.84 };
/** The frames the still pictures show (reduced motion, no script): one per chapter. */
export const STILLS: Record<Beat, number> = { roots: 27, stem: 40, leaves: 76, bloom: 95 };

/**
 * Only the plant changes from frame to frame (the camera, light and soil hold still), so each frame
 * is sent as just its strip around the plant, drawn over one plate of the whole scene
 * (scripts/build-grow.mjs). The strip, as fractions of the frame's width: 976 + 920 px of 2560,
 * which are whole pixels at 1600 wide too (610 + 575).
 */
export const STRIP = { x: 976 / 2560, w: 920 / 2560 } as const;
/** The point of the frame kept in view when a screen crops it (the plant, a little right of centre): CSS object-position. */
export const ANCHOR = { x: 0.57, y: 0.5 } as const;

const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));

/** How far through the scene the scroll is (0 at its top, 1 at its end) → growth, holding still a moment at each end. */
export function growthAt(progress: number): number {
  return clamp((progress - 0.02) / 0.86);
}

/** The chapter whose caption shows at this stage of growth (none while it's still a seed). */
export function beatAt(growth: number): Beat | null {
  let at: Beat | null = null;
  for (const b of BEATS) if (growth >= STARTS[b]) at = b;
  return at;
}

/** The order to fetch the frames in: the first and last, then every 8th so scrubbing works at once, then finer. */
export function loadOrder(n = GROW_FRAMES): number[] {
  const order: number[] = [];
  const seen = new Set<number>();
  const add = (i: number) => {
    if (i >= 0 && i < n && !seen.has(i)) {
      seen.add(i);
      order.push(i);
    }
  };
  add(0);
  add(n - 1);
  for (const step of [8, 4, 2, 1]) for (let i = 0; i < n; i += step) add(i);
  return order;
}

/** The arrived frame nearest to `i` (the earlier one on a tie), or -1 if none has arrived. */
export function nearestLoaded(i: number, loaded: ArrayLike<boolean>): number {
  for (let d = 0; d < loaded.length; d++) {
    if (i - d >= 0 && loaded[i - d]) return i - d;
    if (i + d < loaded.length && loaded[i + d]) return i + d;
  }
  return -1;
}

/** Where a picture lands when it covers a box (CSS object-fit: cover with object-position ax ay). */
export function cover(boxW: number, boxH: number, imgW: number, imgH: number, ax = 0.5, ay = 0.5) {
  const s = Math.max(boxW / imgW, boxH / imgH);
  const w = imgW * s;
  const h = imgH * s;
  return { x: (boxW - w) * ax, y: (boxH - h) * ay, w, h };
}
