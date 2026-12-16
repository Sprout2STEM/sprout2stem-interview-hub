/**
 * The site-wide seasonal physics (components/fx/site-life.tsx draws it):
 *   - snow caps that build up along the top edges of cards in winter and shake off in a shower;
 *   - things that drift down as you scroll (snowflakes, blossom petals, dandelion fluff, leaves, by
 *     season), fluttering like paper, blown by the scroll, piling up at the bottom of the page where
 *     a fast pointer kicks them up.
 * Pure numbers in screen pixels and seconds.
 */
export type Season = "winter" | "spring" | "summer" | "autumn";
export type PieceKind = "flake" | "petal" | "fluff" | "leaf";
export const PIECE_FOR: Record<Season, PieceKind> = { winter: "flake", spring: "petal", summer: "fluff", autumn: "leaf" };

// ───────────── Snow caps ─────────────
export const CAP_COLUMN = 4;
export const CAP_MAX = 5;
const CAP_RATE = 0.3; // px a second

export interface Cap { heights: number[]; regrowAt: number }

/** How deep the snow gets in column `i`: a little uneven, like real snow on a ledge. */
export const capLimit = (i: number) => CAP_MAX * (0.68 + 0.32 * Math.sin(i * 0.9 + Math.sin(i * 0.37) * 2) ** 2);
export interface Flurry { x: number; y: number; vx: number; vy: number; fell: number; r: number }

/** A cap for a card edge `width` px wide between rounded corners of `radius`. */
export function makeCap(width: number, radius: number, full = false): Cap {
  const n = Math.max(0, Math.floor((width - 2 * radius) / CAP_COLUMN));
  return { heights: Array.from({ length: n }, (_, i) => (full ? capLimit(i) : 0)), regrowAt: 0 };
}

/** Builds the cap up (a little unevenly) once `now` has passed its regrow time. */
export function growCap(cap: Cap, dt: number, now: number, rand: () => number): void {
  if (now < cap.regrowAt) return;
  for (let i = 0; i < cap.heights.length; i++) {
    const h = cap.heights[i]!;
    const limit = capLimit(i);
    if (h < limit) cap.heights[i] = Math.min(limit, h + CAP_RATE * dt * (0.5 + rand()));
  }
}

export const capFull = (cap: Cap) => cap.heights.every((h, i) => h >= capLimit(i) - 0.01);

/** Shakes the snow off: every column with snow becomes a falling bit; the cap rebuilds after `pause` s. */
export function shakeCap(cap: Cap, left: number, top: number, radius: number, now: number, rand: () => number, pause = 8): Flurry[] {
  const out: Flurry[] = [];
  cap.heights.forEach((h, i) => {
    if (h < 0.5) return;
    out.push({ x: left + radius + (i + 0.5) * CAP_COLUMN, y: top - h / 2, vx: (rand() - 0.5) * 80, vy: -(20 + rand() * 60), fell: 0, r: 0.8 + h * 0.25 });
  });
  cap.heights.fill(0);
  cap.regrowAt = now + pause;
  return out;
}

/** The shower: gravity, a little drag; returns the bits still visible (they fade after ~120 px). */
export function stepFlurry(list: Flurry[], dt: number): Flurry[] {
  let left = Math.min(Math.max(dt, 0), 1);
  while (left > 1e-9) {
    const h = Math.min(1 / 60, left);
    left -= h;
    flurryStep(list, h);
  }
  return list.filter((f) => f.fell < 120);
}

function flurryStep(list: Flurry[], h: number) {
  for (const f of list) {
    f.vy += 600 * h;
    f.vx *= 1 - 1.2 * h;
    f.x += f.vx * h;
    const dy = f.vy * h;
    f.y += dy;
    f.fell += Math.max(0, dy);
  }
}

// ───────────── Falling pieces and the pile ─────────────
/** While falling, y is on screen; once resting in the pile, y is its height above the page's bottom edge. */
export interface Piece { x: number; y: number; vx: number; vy: number; angle: number; spin: number; flip: number; phase: number; size: number; hue: number; kind: PieceKind; resting: boolean }
export interface Pile { pieces: Piece[]; columns: number[] }

export const PILE_COLUMN = 8;
export const MAX_FALLING = 60;
export const MAX_PILE = 150;
const TERMINAL: Record<PieceKind, number> = { flake: 55, petal: 70, fluff: 22, leaf: 90 };
const SWAY: Record<PieceKind, number> = { flake: 18, petal: 40, fluff: 26, leaf: 60 };

export function makePiece(kind: PieceKind, w: number, rand: () => number, atTop = true, h = 0): Piece {
  return {
    x: rand() * w,
    y: atTop ? -20 - rand() * 60 : rand() * h,
    vx: 0,
    vy: TERMINAL[kind] * (0.6 + rand() * 0.4),
    angle: rand() * Math.PI * 2,
    spin: (rand() - 0.5) * (kind === "leaf" ? 3 : 1.5),
    flip: rand() * Math.PI,
    phase: rand() * Math.PI * 2,
    size: { flake: 2.5 + rand() * 2, petal: 6 + rand() * 3, fluff: 7 + rand() * 4, leaf: 9 + rand() * 5 }[kind],
    hue: rand(),
    kind,
    resting: false,
  };
}

/** How many new pieces a scroll of `speed` px/s sends over `dt` seconds (none when still). */
export function spawnCount(speed: number, dt: number, falling: number, rand: () => number): number {
  if (falling >= MAX_FALLING) return 0;
  const rate = Math.min(14, Math.abs(speed) / 140); // pieces a second
  const want = rate * dt;
  return Math.floor(want) + (rand() < want % 1 ? 1 : 0);
}

/**
 * Flutters the falling pieces down (terminal speed, sway, tumble), blown by `wind` (px/s); a piece
 * that reaches the pile at `floor` (the page's bottom edge on screen), or leaves the bottom of the
 * screen `viewH` on its way there, lands on the pile. Returns the ones still falling.
 */
export function stepPieces(list: Piece[], pile: Pile, dt: number, env: { w: number; floor: number; viewH: number; wind: number; t: number }): Piece[] {
  let left = Math.min(Math.max(dt, 0), 1);
  let falling = list;
  while (left > 1e-9) {
    const h = Math.min(1 / 30, left);
    left -= h;
    falling = piecesStep(falling, pile, h, env);
  }
  return falling;
}

function piecesStep(list: Piece[], pile: Pile, h: number, env: { w: number; floor: number; viewH: number; wind: number; t: number }): Piece[] {
  const still: Piece[] = [];
  for (const p of list) {
    const sway = Math.sin(env.t * (p.kind === "fluff" ? 0.8 : 1.7) + p.phase) * SWAY[p.kind];
    p.vx += (sway + env.wind - p.vx) * Math.min(1, 2.2 * h);
    p.vy += (TERMINAL[p.kind] - p.vy) * Math.min(1, 1.6 * h);
    p.x += p.vx * h;
    p.y += p.vy * h;
    p.angle += p.spin * h;
    p.flip += (p.kind === "leaf" ? 3.2 : 1.8) * h;
    if (p.y >= Math.min(surface(pile, p.x, env.floor), env.viewH + 20)) land(pile, p);
    else still.push(p);
  }
  return still;
}

/** Where the pile's top is at `x` (screen px), with the page's bottom edge at `floor`. */
export function surface(pile: Pile, x: number, floor: number): number {
  return floor - (pile.columns[Math.max(0, Math.floor(x / PILE_COLUMN))] ?? 0);
}

function land(pile: Pile, p: Piece) {
  const c = Math.max(0, Math.floor(p.x / PILE_COLUMN));
  while (pile.columns.length <= c + 1) pile.columns.push(0);
  p.resting = true;
  p.y = pile.columns[c]!; // its height above the page's bottom edge
  p.vx = p.vy = 0;
  pile.columns[c] = pile.columns[c]! + p.size * 0.35;
  if (c > 0) pile.columns[c - 1] = Math.max(pile.columns[c - 1]!, pile.columns[c]! * 0.6);
  pile.columns[c + 1] = Math.max(pile.columns[c + 1]!, pile.columns[c]! * 0.6);
  pile.pieces.push(p);
  if (pile.pieces.length > MAX_PILE) pile.pieces.shift();
}

/**
 * A fast pointer through the pile throws the pieces near it up and away: returns them as falling
 * pieces again (and lowers the pile). `floor` is the page's bottom edge on screen now.
 */
export function kick(pile: Pile, pointer: { x: number; y: number; vx: number; speed: number }, floor: number, rand: () => number): Piece[] {
  if (pointer.speed < 500) return [];
  const top = surface(pile, pointer.x, floor);
  if (pointer.y < top - 40 || pointer.y > floor + 10) return [];
  const thrown: Piece[] = [];
  pile.pieces = pile.pieces.filter((p) => {
    if (Math.abs(p.x - pointer.x) > 46) return true;
    p.resting = false;
    p.vx = pointer.vx * 0.4 + (rand() - 0.5) * 120;
    p.vy = -(220 + rand() * 260);
    p.y = floor - p.y - 2; // back to screen position, just above where it lay
    thrown.push(p);
    return false;
  });
  if (thrown.length) {
    pile.columns = pile.columns.map(() => 0);
    for (const p of pile.pieces) {
      const c = Math.max(0, Math.floor(p.x / PILE_COLUMN));
      while (pile.columns.length <= c) pile.columns.push(0);
      pile.columns[c] = pile.columns[c]! + p.size * 0.35;
    }
  }
  return thrown;
}

/** Thrown pieces fly up under gravity, then flutter down again (stepPieces) once they slow. */
export function stepThrown(list: Piece[], dt: number): { flying: Piece[]; falling: Piece[] } {
  const h = Math.min(Math.max(dt, 0), 0.1);
  const flying: Piece[] = [];
  const falling: Piece[] = [];
  for (const p of list) {
    p.vy += 900 * h;
    p.vx *= 1 - 0.8 * h;
    p.x += p.vx * h;
    p.y += p.vy * h;
    p.angle += p.spin * 3 * h;
    (p.vy > 0 ? falling : flying).push(p);
  }
  return { flying, falling };
}

// ───────────── Season ─────────────
const SOUTH = /^(Australia\/|Antarctica\/|Pacific\/(Auckland|Chatham|Fiji|Tongatapu|Apia|Noumea|Efate)|America\/(Argentina\/|Santiago|Sao_Paulo|Montevideo|Asuncion|La_Paz|Lima|Punta_Arenas)|Africa\/(Johannesburg|Maputo|Harare|Windhoek|Lusaka|Gaborone|Maseru|Mbabane|Blantyre|Lubumbashi)|Indian\/(Mauritius|Reunion|Antananarivo))/;

/** The visitor's season: by month, flipped south of the equator (latitude if known, else the time zone). */
export function visitorSeason(at: Date, tz: string, lat?: number): Season {
  const month = Number(new Intl.DateTimeFormat("en-US", { timeZone: tz, month: "numeric" }).format(at));
  const north: Season = month === 12 || month <= 2 ? "winter" : month <= 5 ? "spring" : month <= 8 ? "summer" : "autumn";
  const south = lat !== undefined ? lat < 0 : SOUTH.test(tz);
  if (!south) return north;
  return ({ winter: "summer", summer: "winter", spring: "autumn", autumn: "spring" } as const)[north];
}
