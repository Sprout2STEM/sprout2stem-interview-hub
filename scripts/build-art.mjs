// Turns the Blender renders (art/blender/clover.py) into the web sizes the home page uses, in
// AVIF (small, sharp) with a WebP fallback, in public/art/. Free and local: no image service.
//   node scripts/build-art.mjs <folder holding sky-<time>-<weather>.png, clover-0.png … clover-3.png
//                               and bloom-<time>-<weather>-0.png … -3.png> [only these names]
// The hero has 12 skies (5 times of day, clear or overcast, plus day and night snow), all 4K.
import { existsSync } from "node:fs";
import { mkdir, stat } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const src = process.argv[2];
if (!src) throw new Error("Give the folder with the renders.");
const out = path.resolve("public/art");
await mkdir(out, { recursive: true });

const TIMES = ["dawn", "day", "golden", "dusk", "night"];
const SKIES = [...TIMES.flatMap((t) => [`sky-${t}-clear`, `sky-${t}-overcast`]), "sky-day-snow", "sky-night-snow"];
export const SIZES = {
  ...Object.fromEntries(SKIES.map((name) => [name, { file: `${name}.png`, widths: [828, 1280, 1920, 2560, 3840] }])),
  ...Object.fromEntries([0, 1, 2, 3].map((i) => [`clover-${i}`, { file: `clover-${i}.png`, widths: [480, 800, 1200, 1600] }])),
  // The flower opening on hover: the head's 609 × 521 patch of each sky, as a bud and half open (--crop flower --open …).
  ...Object.fromEntries(SKIES.flatMap((sky) => [0, 1, 2, 3].map((i) => {
    const name = `${sky.replace(/^sky-/, "bloom-")}-${i}`;
    return [name, { file: `${name}.png`, widths: [305, 609] }];
  }))),
};
// Build only some: node scripts/build-art.mjs <folder> sky-day-clear clover-0
const only = process.argv.slice(3);

let total = 0;
for (const [name, { file, widths }] of Object.entries(SIZES).filter(([n]) => !only.length || only.includes(n))) {
  // Renders kept in separate folders (skies, flower frames): skip what isn't in this one, unless asked for by name.
  if (!existsSync(path.join(src, file))) { if (only.length) throw new Error(`missing ${file}`); continue; }
  for (const w of widths) {
    const img = sharp(path.join(src, file)).resize({ width: w });
    const q = name.startsWith("sky-") ? { avif: 62, webp: 82 } : { avif: 56, webp: 78 };
    for (const [ext, encode] of [["avif", (s) => s.avif({ quality: q.avif, effort: 6 })], ["webp", (s) => s.webp({ quality: q.webp })]]) {
      const target = path.join(out, `${name}-${w}.${ext}`);
      await encode(img.clone()).toFile(target);
      const kb = Math.round((await stat(target)).size / 1024);
      total += kb;
      console.log(`${name}-${w}.${ext} ${kb} KB`);
    }
  }
}
console.log(`total ${total} KB`);
