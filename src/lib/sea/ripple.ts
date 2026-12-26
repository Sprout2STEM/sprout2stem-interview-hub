/**
 * The water behind every page: a height field that obeys the wave equation. A push anywhere spreads as
 * a ring, rings pass through each other, and they bounce off whatever is solid (the page's blocks, the
 * sky above the waterline, the sea floor). Pure numbers on a grid of square cells; components/sea/
 * living-sea.tsx draws it.
 */
const COUPLING = 0.24; // the wave's speed squared, in cells per step (0.5 or more would blow up)
const DAMPING = 0.9935;
const SPONGE = 5; // cells at the window's sides where waves die away instead of bouncing back
export const RIPPLE_STEPS_PER_SECOND = 120;

export interface Box { left: number; top: number; right: number; bottom: number }

export class RippleField {
  height: Float32Array;
  private speed: Float32Array;
  solid: Uint8Array;
  private sponge: Float32Array;
  /** The strongest movement seen in the last step: 0 means still water. */
  energy = 0;

  constructor(readonly cols: number, readonly rows: number) {
    const n = cols * rows;
    this.height = new Float32Array(n);
    this.speed = new Float32Array(n);
    this.solid = new Uint8Array(n);
    this.sponge = new Float32Array(cols);
    for (let x = 0; x < cols; x++) {
      const edge = Math.min(x, cols - 1 - x);
      this.sponge[x] = edge < SPONGE ? DAMPING * (0.8 + (0.2 * edge) / SPONGE) : DAMPING;
    }
  }

  /** Marks what waves bounce off, in cells. */
  setSolids(boxes: readonly Box[]) {
    this.solid.fill(0);
    for (const b of boxes) {
      const x0 = Math.max(0, Math.round(b.left)), x1 = Math.min(this.cols, Math.round(b.right));
      const y0 = Math.max(0, Math.round(b.top)), y1 = Math.min(this.rows, Math.round(b.bottom));
      if (x1 <= x0) continue;
      for (let y = y0; y < y1; y++) {
        const row = y * this.cols;
        this.solid.fill(1, row + x0, row + x1);
        this.height.fill(0, row + x0, row + x1);
        this.speed.fill(0, row + x0, row + x1);
      }
    }
  }

  /** Pushes the water down (or up, below 0) in a soft round patch. */
  push(cx: number, cy: number, radius: number, strength: number) {
    const r = Math.max(1, radius);
    const x0 = Math.max(1, Math.floor(cx - r)), x1 = Math.min(this.cols - 2, Math.ceil(cx + r));
    const y0 = Math.max(1, Math.floor(cy - r)), y1 = Math.min(this.rows - 2, Math.ceil(cy + r));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const d = Math.hypot(x - cx, y - cy) / r;
        const i = y * this.cols + x;
        if (d < 1 && !this.solid[i]) this.speed[i]! -= strength * (0.5 + 0.5 * Math.cos(Math.PI * d));
      }
    }
    this.energy = Math.max(this.energy, Math.abs(strength));
  }

  /** Moves the whole field by whole rows (the page scrolled): the water stays with the page. */
  shiftRows(rows: number) {
    if (!rows) return;
    const n = this.cols * this.rows;
    const by = Math.max(-n, Math.min(n, rows * this.cols));
    for (const a of [this.height, this.speed]) {
      if (by > 0) {
        a.copyWithin(0, by);
        a.fill(0, n - by);
      } else {
        a.copyWithin(-by, 0, n + by);
        a.fill(0, 0, -by);
      }
    }
  }

  step() {
    const { cols, rows, height: h, speed: v, solid: s, sponge } = this;
    for (let y = 1; y < rows - 1; y++) {
      const row = y * cols;
      for (let x = 1; x < cols - 1; x++) {
        const i = row + x;
        if (s[i]) continue;
        const own = h[i]!;
        // A solid neighbour counts as this cell's own height, which is what makes a wave bounce.
        const sum = (s[i - 1] ? own : h[i - 1]!) + (s[i + 1] ? own : h[i + 1]!) + (s[i - cols] ? own : h[i - cols]!) + (s[i + cols] ? own : h[i + cols]!);
        v[i] = (v[i]! + (sum - 4 * own) * COUPLING) * sponge[x]!;
      }
    }
    let most = 0;
    const end = cols * (rows - 1);
    for (let i = cols; i < end; i++) {
      const vi = v[i]!;
      if (vi === 0) continue;
      const next = (h[i]! + vi) * 0.9985; // a slow pull back to level, so the water never stays raised
      h[i] = next;
      const a = vi < 0 ? -vi : vi;
      if (a > most) most = a;
    }
    this.energy = most;
    if (most < 0.0004) this.still();
  }

  still() {
    this.height.fill(0);
    this.speed.fill(0);
    this.energy = 0;
  }

  /** The height at a cell, 0 outside the grid. */
  at(x: number, y: number): number {
    const cx = Math.round(x), cy = Math.round(y);
    return cx < 0 || cy < 0 || cx >= this.cols || cy >= this.rows ? 0 : this.height[cy * this.cols + cx]!;
  }
}

/** Water this close to level can't move a block, so blocks come to rest soon after a wave has gone by. */
const SLACK = 0.03;
const felt = (p: number) => (Math.abs(p) <= SLACK ? 0 : p - Math.sign(p) * SLACK);

/** How a block is pushed by the water around it: sideways, up or down, and turning (each about -1 … 1). */
export function pressureOn(field: RippleField, b: Box): { x: number; y: number; turn: number } {
  const SAMPLES = 5;
  let left = 0, right = 0, top = 0, bottom = 0, turn = 0;
  for (let k = 0; k < SAMPLES; k++) {
    const t = (k + 0.5) / SAMPLES;
    const y = b.top + (b.bottom - b.top) * t;
    const x = b.left + (b.right - b.left) * t;
    left += field.at(b.left - 1.5, y);
    right += field.at(b.right + 1.5, y);
    const up = field.at(x, b.top - 1.5), down = field.at(x, b.bottom + 1.5);
    top += up;
    bottom += down;
    turn += (up - down) * (t - 0.5) * 2;
  }
  return { x: felt((left - right) / SAMPLES), y: felt((top - bottom) / SAMPLES), turn: felt(turn / SAMPLES) };
}

/**
 * A square tile (`size` × `size`, 0–255) of the bright net that sunlight throws through water: the
 * lines are where two of the scattered points are equally near. It repeats without a seam.
 */
export function causticTile(size: number, points: number, rand: () => number): Uint8Array {
  const p = Array.from({ length: points }, () => [rand() * size, rand() * size] as const);
  const out = new Uint8Array(size * size);
  const reach = size / Math.sqrt(points);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let first = 1e9, second = 1e9;
      for (const [px, py] of p) {
        let dx = Math.abs(px - x), dy = Math.abs(py - y);
        if (dx > size / 2) dx = size - dx;
        if (dy > size / 2) dy = size - dy;
        const d = dx * dx + dy * dy;
        if (d < first) { second = first; first = d; } else if (d < second) second = d;
      }
      const gap = (Math.sqrt(second) - Math.sqrt(first)) / reach;
      out[y * size + x] = Math.round(255 * Math.max(0, 1 - gap * 2.6) ** 1.6);
    }
  }
  return out;
}
