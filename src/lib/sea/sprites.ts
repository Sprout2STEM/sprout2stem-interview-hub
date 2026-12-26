/**
 * The sea's small pixel pictures, drawn from letters (one letter, one square) onto little canvases.
 * Original drawings for the Hub, in the main site's colours. Browser only.
 */
const COLOURS: Record<string, string> = {
  k: "#020814", n: "#0b2436", d: "#061a2c", m: "#12405f", b: "#9fd8f5", c: "#35cfee", w: "#f4f7e8",
  g: "#7ee08a", h: "#97c674", e: "#2c8a5f", y: "#ffd166", o: "#ff6f91", r: "#c8365c", p: "#4f7aa6",
};

const FISH = [
  "....aa.........",
  "a..aaaaaa......",
  "aa.aaaaaaaaa...",
  "tasssssssssawa.",
  "aa.aaaaaaaaaa..",
  "a..aaaaaaa.....",
  "....aa.........",
];
const FISH_BEAT = [
  "....aa.........",
  "...aaaaaa......",
  "aa.aaaaaaaaa...",
  ".tsssssssssawa.",
  ".a.aaaaaaaaaa..",
  "aa.aaaaaaa.....",
  "....aa.........",
];
/** Body, stripe and tail tip of each kind of fish: two shadows, like the main site's, and two that glow. */
export const FISH_KINDS = [
  { a: "d", s: "d", t: "d", w: "b" },
  { a: "d", s: "c", t: "o", w: "w" },
  { a: "m", s: "y", t: "y", w: "w" },
  { a: "d", s: "g", t: "g", w: "w" },
] as const;

const SUB = [
  "............kkk.............",
  "............kck.............",
  "............kk..............",
  "..........kkkkkk............",
  ".........kgggwggk...........",
  "....kkkkkkkkkkkkkkkkkk......",
  "..kkggggggggggggggggggkk....",
  ".kggwwwwgggggwwwwgggggggkk..",
  "kkgwbbbbwgggwbbbbwgghhgggyyk",
  "kkgwbcbbwgggwbcbbwghwwhggyyk",
  "kkgwbbbbwgggwbbbbwgghhgggyyk",
  ".keewwwweeeeewwwweeeeeeekk..",
  "..kkeeeeeeeeeeeeeeeeeekk....",
  "....kkkkkkkkkkkkkkkkkk......",
  "......pp........pp..........",
  "....pppppppppppppppp........",
];
const CRAB = [
  "o..........o",
  "oo........oo",
  ".o..w..w..o.",
  "..oookkooo..",
  ".oooooooooo.",
  "..oooooooo..",
  ".o.o....o.o.",
];
const CLOVER = [".gg.gg.", "gggggg.", ".ggegg.", ".gegeg.", "ggg.ggg", ".gg.gg.", "...e...", "..e...."];
const FLAKE = [".w.", "www", ".w."];
const LEAF = [".yy.", "yyyo", "oyy.", ".o.."];
const PETAL = [".oo", "ooo", "oo."];

export type Sprite = HTMLCanvasElement;

function draw(rows: readonly string[], swap: Record<string, string> = {}): Sprite {
  const c = document.createElement("canvas");
  c.width = Math.max(...rows.map((r) => r.length));
  c.height = rows.length;
  const ctx = c.getContext("2d")!;
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const letter = row[x]!;
      if (letter === ".") continue;
      ctx.fillStyle = COLOURS[swap[letter] ?? letter] ?? "#fff";
      ctx.fillRect(x, y, 1, 1);
    }
  });
  return c;
}

/** Soft round light, for glows and lamps. */
function light(r: number, rgb: string, strength: number): Sprite {
  const c = document.createElement("canvas");
  c.width = c.height = r * 2;
  const ctx = c.getContext("2d")!;
  const g = ctx.createRadialGradient(r, r, 0, r, r, r);
  g.addColorStop(0, `rgb(${rgb} / ${strength})`);
  g.addColorStop(0.4, `rgb(${rgb} / ${strength * 0.35})`);
  g.addColorStop(1, `rgb(${rgb} / 0)`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, r * 2, r * 2);
  return c;
}

/** A round pixel bubble: a thin rim with a glint. */
function bubble(r: number): Sprite {
  const c = document.createElement("canvas");
  c.width = c.height = r * 2 + 1;
  const ctx = c.getContext("2d")!;
  for (let y = 0; y <= r * 2; y++) {
    for (let x = 0; x <= r * 2; x++) {
      const d = Math.hypot(x - r, y - r);
      if (d > r + 0.35) continue;
      const rim = d > r - 0.75;
      const glint = x < r && y < r && Math.abs(d - r * 0.55) < 0.6 && Math.abs(x - y) <= 1;
      ctx.fillStyle = glint ? "rgb(255 255 255 / 0.95)" : rim ? "rgb(207 246 255 / 0.8)" : "rgb(159 216 245 / 0.14)";
      ctx.fillRect(x, y, 1, 1);
    }
  }
  return c;
}

export function makeSprites() {
  return {
    bubbles: [1, 2, 3, 4, 5, 6].map(bubble),
    fish: FISH_KINDS.map((k) => [draw(FISH, k), draw(FISH_BEAT, k)] as const),
    sub: draw(SUB),
    crab: draw(CRAB),
    clover: draw(CLOVER),
    flake: draw(FLAKE),
    leaf: draw(LEAF),
    petal: draw(PETAL),
    glow: light(24, "110 225 255", 0.5),
    lamp: light(20, "255 226 140", 0.8),
  };
}
export type Sprites = ReturnType<typeof makeSprites>;
