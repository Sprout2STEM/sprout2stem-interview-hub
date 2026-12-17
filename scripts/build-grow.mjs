// Turns the "Watch it grow" renders (art/blender/grow.py) into what the home page loads. Free and local.
//   node scripts/build-grow.mjs <folder with grow-000.png … grow-095.png (2560 × 1440), grow-8k.png and beats.txt>
// Only the plant changes from frame to frame, so each frame is sent as its strip around the plant
// (STRIP in src/lib/grow.ts), drawn over one plate of the whole scene. Makes, AVIF with WebP beside:
//   public/art/grow/m-000 …  the strips at 1600-wide scale (575 × 900), for most screens
//   public/art/grow/h-000 …  at full 2560 scale (920 × 1440), for sharp screens and phones
//   public/art/grow-plate-{1600,2560}               the whole scene (frame 0), under the strips
//   public/art/grow-{roots,stem,leaves,bloom}-{800,1600}   the still pictures (reduced motion, no script)
//   public/art/grow-bloom-{1920,3840,5120,7680}     the last frame rendered in 8K, shown at full bloom
//   src/lib/grow-beats.ts   where the root tip, shoot, leaves and flower are in each frame (the captions' lines)
// Frames not rendered yet are skipped (handy for a look while the rest render); the count says what's missing.
import { existsSync } from "node:fs";
import { readFile, mkdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const FRAMES = 96;
const STRIP = { left: 976, width: 920 }; // of 2560: keep in step with STRIP in src/lib/grow.ts
const STILLS = { roots: 27, stem: 40, leaves: 76, bloom: 95 }; // and STILLS there
const src = process.argv[2];
if (!src) throw new Error("Give the folder with the renders.");
const art = path.resolve("public/art");
const out = path.join(art, "grow");
await mkdir(out, { recursive: true });
const pad = (i) => String(i).padStart(3, "0");
const frameFile = (i) => path.join(src, `grow-${pad(i)}.png`);
let total = 0;
const save = async (img, target, avif, webp) => {
  const sizes = [];
  for (const [ext, encode] of [["avif", (s) => s.avif(avif)], ["webp", (s) => s.webp(webp)]]) {
    await encode(img.clone()).toFile(`${target}.${ext}`);
    const kb = Math.round((await stat(`${target}.${ext}`)).size / 1024);
    if (ext === "avif") total += kb; // what most browsers fetch
    sizes.push(`${ext} ${kb} KB`);
  }
  return sizes.join(", ");
};

// Each strip fades into the plate over its outer 40 px (the plant is well inside), so the little that
// does change beside the plant (the low sun's leaf shadows at the horizon) never shows a hard edge.
const edges = (width, height, feather) => {
  const a = Buffer.alloc(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) a[y * width + x] = Math.round(255 * Math.min(1, (x + 0.5) / feather, (width - x - 0.5) / feather));
  }
  return a;
};
// The strip at a scale (1 = the 2560 frame's, 0.625 = 1600's), with soft edges: sized first, then given its alpha.
const stripOf = async (i, scale) => {
  const width = Math.round(STRIP.width * scale), height = Math.round(1440 * scale);
  const rgb = await sharp(frameFile(i)).extract({ left: STRIP.left, top: 0, width: STRIP.width, height: 1440 })
    .resize({ width, height }).removeAlpha().raw().toBuffer();
  return sharp(rgb, { raw: { width, height, channels: 3 } }).joinChannel(edges(width, height, Math.round(40 * scale)), { raw: { width, height, channels: 1 } });
};
// A frame already made from the same render is kept (so this can run while the rest render).
const fresh = async (i) => {
  const outs = ["h", "m"].flatMap((t) => ["avif", "webp"].map((e) => path.join(out, `${t}-${pad(i)}.${e}`)));
  if (!outs.every(existsSync)) return false;
  const made = Math.min(...(await Promise.all(outs.map(async (f) => (await stat(f)).mtimeMs))));
  return made > (await stat(frameFile(i))).mtimeMs;
};
let made = 0;
for (let i = 0; i < FRAMES; i++) {
  if (!existsSync(frameFile(i))) continue;
  made++;
  if (await fresh(i)) continue;
  const h = await save(await stripOf(i, 1), path.join(out, `h-${pad(i)}`), { quality: 44, effort: 4 }, { quality: 66, effort: 5 });
  const m = await save(await stripOf(i, 0.625), path.join(out, `m-${pad(i)}`), { quality: 50, effort: 4 }, { quality: 70, effort: 5 });
  console.log(`frame ${pad(i)}: m ${m} · h ${h}`);
}
console.log(`${made} of ${FRAMES} frames`);

if (existsSync(frameFile(0))) {
  for (const w of [1600, 2560]) {
    console.log(`plate ${w}: ${await save(sharp(frameFile(0)).resize({ width: w }), path.join(art, `grow-plate-${w}`), { quality: 52, effort: 6 }, { quality: 76 })}`);
  }
}
for (const [name, i] of Object.entries(STILLS)) {
  if (!existsSync(frameFile(i))) continue;
  for (const w of [800, 1600]) {
    console.log(`still ${name} ${w}: ${await save(sharp(frameFile(i)).resize({ width: w }), path.join(art, `grow-${name}-${w}`), { quality: 54, effort: 6 }, { quality: 76 })}`);
  }
}

// The 8K finish.
const big = path.join(src, "grow-8k.png");
if (!existsSync(big)) console.log("no grow-8k.png yet: skipping the 8K bloom");
else {
  for (const w of [1920, 3840, 5120, 7680]) {
    const img = sharp(big, { limitInputPixels: false }).resize({ width: w });
    console.log(`bloom ${w}: ${await save(img, path.join(art, `grow-bloom-${w}`), { quality: 54, effort: w > 4000 ? 3 : 5 }, { quality: 80 })}`);
  }
}

// Beats: "<frame> {json}" lines from grow.py, the last run of each frame winning.
const beats = Array.from({ length: FRAMES }, () => ({}));
for (const line of (await readFile(path.join(src, "beats.txt"), "utf8")).split(/\r?\n/)) {
  const m = /^(\d{3}) (\{.*\})$/.exec(line.trim());
  if (!m) continue;
  beats[Number(m[1])] = Object.fromEntries(Object.entries(JSON.parse(m[2])).map(([k, v]) => [k, [v.x, v.y]]));
}
await writeFile(
  path.resolve("src/lib/grow-beats.ts"),
  `// Made by scripts/build-grow.mjs from art/blender/grow.py's BEATS: for each of the ${FRAMES} frames, where the
// root tip, the shoot, the four-leaf clover and the flower are, as [x, y] percent of the frame.
import type { Beat } from "./grow";

export const GROW_BEATS: Partial<Record<Beat, readonly [number, number]>>[] = [
${beats.map((b) => `  ${JSON.stringify(b)},`).join("\n")}
];
`,
);
console.log(`total ${total} KB of AVIF`);
