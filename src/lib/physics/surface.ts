/**
 * The hero's surface map (art/blender/clover.py --map → public/art/clover-map.png): for every point of
 * the 16:9 picture, what the camera sees there. Made by casting a ray per cell through the same camera
 * as the 4K renders, so the live weather knows where the leaves, stems, flower and ground are.
 *
 *   R  inverse depth: 0 the nearest surface … 254 the farthest; 255 sky
 *   G  kind in the top 3 bits, how much the surface faces up in the low 5 bits
 *   B  which way it tilts on screen: 128 level, above facing right, below facing left
 */
export const SKY = 0;
export const GROUND = 1;
export const LEAF = 2;
export const STEM = 3;
export const FLOWER = 4;

export interface SurfaceMap {
  w: number;
  h: number;
  /** RGB, three bytes a cell, rows from the top. */
  px: Uint8Array;
}

export interface Surface {
  /** 0 nearest … 1 farthest (inverse depth, so finest close to the camera). */
  depth: number;
  kind: number;
  /** 0 a wall … 1 facing straight up. */
  up: number;
  /** -1 facing left … 1 facing right, on screen. */
  tilt: number;
}

/** From a canvas's ImageData (RGBA). */
export function readSurfaceMap(w: number, h: number, rgba: ArrayLike<number>): SurfaceMap {
  const px = new Uint8Array(w * h * 3);
  for (let i = 0; i < w * h; i++) {
    px[i * 3] = rgba[i * 4]!;
    px[i * 3 + 1] = rgba[i * 4 + 1]!;
    px[i * 3 + 2] = rgba[i * 4 + 2]!;
  }
  return { w, h, px };
}

/** What's at a point given as fractions of the picture (0–1 across, 0–1 down); null for sky or off the picture. */
export function surfaceAt(map: SurfaceMap, fx: number, fy: number): Surface | null {
  if (!(fx >= 0 && fx < 1 && fy >= 0 && fy < 1)) return null;
  const i = (Math.floor(fy * map.h) * map.w + Math.floor(fx * map.w)) * 3;
  const r = map.px[i]!;
  if (r === 255) return null;
  const g = map.px[i + 1]!;
  return { depth: r / 254, kind: g >> 5, up: (g & 31) / 31, tilt: (map.px[i + 2]! - 128) / 127 };
}
