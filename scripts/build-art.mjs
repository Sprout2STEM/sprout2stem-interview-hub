// Turns the Blender renders (art/blender/sprout.py) into the web sizes the home page uses, in
// AVIF (small, sharp) with a WebP fallback, in public/art/. Free and local: no image service.
//   node scripts/build-art.mjs <folder holding hero-4k.png and stage-0.png … stage-3.png>
import { mkdir, stat } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const src = process.argv[2];
if (!src) throw new Error("Give the folder with the renders.");
const out = path.resolve("public/art");
await mkdir(out, { recursive: true });

export const SIZES = {
  hero: { file: "hero-4k.png", widths: [828, 1280, 1920, 2560, 3840] },
  ...Object.fromEntries([0, 1, 2, 3].map((i) => [`stage-${i}`, { file: `stage-${i}.png`, widths: [480, 800, 1200, 1600] }])),
};

let total = 0;
for (const [name, { file, widths }] of Object.entries(SIZES)) {
  for (const w of widths) {
    const img = sharp(path.join(src, file)).resize({ width: w });
    const q = name === "hero" ? { avif: 62, webp: 82 } : { avif: 56, webp: 78 };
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
