import { makeAfloat, makeLetter, spring, stepAfloat, stepLetter, stepPendulum, type Afloat, type Letter, type Spring } from "@/lib/sea/bodies";
import { burst, fade, stepBits, type Bit } from "@/lib/sea/burst";
import {
  inside, makeBubble, makeFish, makeJelly, makeSpecks, makeSub, squeeze, stepBubbles, stepCrumbs, stepFish, stepJelly, stepSpecks, stepSub,
  type Bubble, type Crumb, type Fish, type Jelly, type Sea, type Speck, type Sub,
} from "@/lib/sea/life";
import { causticTile, pressureOn, RIPPLE_STEPS_PER_SECOND, RippleField, type Box } from "@/lib/sea/ripple";
import { chosenOn, rest } from "@/lib/sea/motion";
import { Pace } from "@/lib/sea/pace";
import { makeRope, stepRope, type Rope } from "@/lib/sea/rope";
import { makeSprites, type Sprite } from "@/lib/sea/sprites";
import { COLUMN, stepHull, Waterline, type Hull } from "@/lib/sea/waterline";

/**
 * The one loop behind everything that moves on the Hub (the sums are in src/lib/sea/). Each frame it
 * moves the water, lets the water push the page's blocks, moves what swims, and draws it all at half
 * size so it stays pixel art and costs little. It:
 *   - sleeps when nobody has touched the page for a while, when the tab is hidden, and during a call;
 *   - does less by itself on a slow computer (`tier` 3 to 1), measured as it runs, and stops altogether
 *     on one that can't show even that smoothly, rather than being choppy;
 *   - fades itself out behind words that sit straight on the water, so they stay easy to read;
 *   - keeps a form still while someone types in it.
 * Styles are set through the CSS object model, which the strict Content Security Policy allows.
 */
const PX = 2; // window pixels per drawn pixel
const SLEEP_AFTER = 45_000;
const SOLID = ".card, .cream-panel, .ticket, [data-solid]";
const TYPING = "input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]), textarea, select";
const TILE = 128;
const WAVE_COLOUR = { hero: "#2880ae", shore: "#1f6c98" };
const PAPER = ["#7ee08a", "#ff6f91", "#ffd166", "#9fd8f5", "#35cfee"];

interface Block { el: HTMLElement; body: Afloat; box: Box; hang: Spring | null; tipBy: number; seen: boolean; moved: boolean; shine: number }
interface Glyph { el: HTMLElement; body: Letter; x: number; y: number }
interface CloudBit { el: SVGElement; x: Spring; y: Spring; cx: number; cy: number; r: number }
interface Flake { x: number; y: number; vx: number; vy: number; angle: number; seed: number }

export interface SeaEngine { stop(): void; surge(): void }

export function startSea(back: HTMLCanvasElement, front: HTMLCanvasElement, gauge: HTMLElement | null): SeaEngine | null {
  const ctx = back.getContext("2d");
  const fx = front.getContext("2d");
  const grid = document.createElement("canvas");
  const gctx = grid.getContext("2d");
  if (!ctx || !fx || !gctx) return null;
  const root = document.documentElement;
  const rand = Math.random;
  const art = makeSprites();
  const tile = causticTile(TILE, 24, rand);
  const shades = makeShades();
  const month = new Date().getMonth();
  const falls: Sprite | null = month === 11 || month < 2 ? art.flake : month < 5 ? art.petal : month > 7 ? art.leaf : null;

  const device = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  let tier = device.connection?.saveData ? 1 : (device.hardwareConcurrency ?? 8) <= 4 || (device.deviceMemory ?? 8) <= 4 || window.innerWidth < 700 ? 2 : 3;

  let w = 0, h = 0, cell = 6;
  let field: RippleField | null = null;
  let pixels: ImageData | null = null;
  let ink = new Uint32Array(0);
  let origin = 0; // the page row at the top of the grid

  let scroll = window.scrollY, scrollV = 0;
  let topPage = 0, floorPage = Infinity;
  let calm: Box[] = [];
  const blocks = new Map<HTMLElement, Block>();
  let glyphs: Glyph[] = [];
  let clouds: CloudBit[] = [];
  const told = new WeakSet<Element>();
  let first = true;

  let sky: { el: HTMLCanvasElement; ctx: CanvasRenderingContext2D; hero: boolean; top: number; w: number; h: number; base: number; line: Waterline } | null = null;
  let flakes: Flake[] = [];
  let boat: { el: HTMLElement; hull: Hull; at: number; half: number; rest: number } | null = null;
  let weed: { el: HTMLCanvasElement; ctx: CanvasRenderingContext2D; top: number; w: number; h: number; ropes: { rope: Rope; x: number; light: boolean }[] } | null = null;
  const crab = { x: 0.62, v: 14, y: 0, vy: 0, fright: 0 };
  let clover: { el: HTMLElement; spin: Spring } | null = null;

  const sea: Sea = { w: 0, h: 0, top: 0, floor: 0, solids: [], words: [], pointer: null, t: 0, rand };
  let fish: Fish[] = [];
  let specks: Speck[] = [];
  let bubbles: Bubble[] = [];
  let crumbs: Crumb[] = [];
  let bits: Bit[] = [];
  let sub: Sub | null = null;
  let jelly: Jelly | null = null;
  let rings: { x: number; y: number; age: number }[] = [];
  let nextBubble = 0.5, nextPing = 7;

  const mouse = { x: -9999, y: -9999, vx: 0, vy: 0, here: false, at: 0, moved: 0, dry: true };
  let held: { dx: number; dy: number } | null = null;
  const needle: Spring = { x: 0, v: 0 };

  let frame = 0, last = 0, stepsOwed = 0, dirty = true, measured = 0, lastInput = performance.now();
  const best = tier, pace = new Pace();
  let work = 0, called = 0, skip = false;
  let gaugeShows = false, pageHeight = 1;
  let state: "live" | "asleep" | "off" = "live";
  const say = (s: typeof state) => {
    state = s;
    root.dataset.sea = s;
    root.dataset.seaTier = String(tier);
  };

  // ───────────── Sizes and places ─────────────
  function size() {
    w = root.clientWidth;
    h = window.innerHeight;
    // Setting a canvas's size wipes it, so only when it changes, and then it's drawn again at once (tick).
    for (const c of [back, front]) {
      if (c.width === Math.ceil(w / PX) && c.height === Math.ceil(h / PX)) continue;
      c.width = Math.ceil(w / PX);
      c.height = Math.ceil(h / PX);
    }
    ctx!.imageSmoothingEnabled = fx!.imageSmoothingEnabled = false;
    const budget = tier >= 3 ? 42_000 : tier === 2 ? 17_000 : 0;
    if (budget) {
      cell = Math.max(6, Math.ceil(Math.sqrt((w * h) / budget) / PX) * PX);
      field = new RippleField(Math.ceil(w / cell) + 1, Math.ceil(h / cell) + 2);
      grid.width = field.cols;
      grid.height = field.rows;
      pixels = gctx!.createImageData(field.cols, field.rows);
      ink = new Uint32Array(pixels.data.buffer);
      origin = Math.floor(scroll / cell);
    } else field = null;
    sea.w = w;
    sea.h = h;
    dirty = true;
  }

  /** A block's place on the page as the layout has it, whatever the physics is doing to it. */
  function place(el: HTMLElement): Box {
    let left = 0, top = 0;
    for (let e: HTMLElement | null = el; e; e = e.offsetParent as HTMLElement | null) {
      left += e.offsetLeft + (e === el ? 0 : e.clientLeft);
      top += e.offsetTop + (e === el ? 0 : e.clientTop);
    }
    return { left, top, right: left + el.offsetWidth, bottom: top + el.offsetHeight };
  }

  function measure(now: number) {
    dirty = false;
    measured = now;
    if (document.querySelector("[data-sea-off]")) {
      say("off");
      return;
    }
    const y0 = window.scrollY;
    const skyBox = document.querySelector<HTMLElement>(".hero-sky, .shore");
    const bed = document.querySelector<HTMLElement>(".seabed");
    topPage = skyBox ? place(skyBox).bottom : -200;
    floorPage = bed ? place(bed).top : Infinity;

    // Blocks: new ones start still, or a little low if they're further down the page, to rise into place when they're reached.
    const found = new Set<HTMLElement>();
    for (const el of document.querySelectorAll<HTMLElement>(SOLID)) {
      if (el.parentElement?.closest(SOLID) || !el.offsetWidth || !el.closest("main")) continue;
      found.add(el);
      const box = place(el);
      const old = blocks.get(el);
      if (old) {
        old.box = box;
        continue;
      }
      const bw = el.offsetWidth, bh = el.offsetHeight;
      // Anything with things to fill in or several to press stays level, so nothing dodges the pointer.
      const heavy = bw > 640 || bw * bh > 240_000 || !!el.querySelector("input:not([type=hidden]), select, textarea, table") || el.querySelectorAll("a, button").length > 2;
      const body = makeAfloat(bw, bh, heavy);
      const seen = box.top < y0 + h;
      if (seen) body.y.v = -(heavy ? 70 : 150); // a swell passes under what's already on screen
      else body.y.x = heavy ? 3 : 14;
      blocks.set(el, { el, body, box, hang: el.matches(".ticket") ? { x: 0, v: 36 } : null, tipBy: Math.max(0.35, Math.min(1, 300 / bw)), seen, moved: false, shine: 0 });
    }
    for (const [el, b] of blocks) if (!found.has(el)) { settle(b); blocks.delete(el); }

    // Words straight on the water: the sea fades behind them.
    calm = [];
    const range = document.createRange();
    for (const el of document.querySelectorAll<HTMLElement>("main :is(h1, h2, h3, p, li, nav :is(a, span), label, dt, dd, [data-calm])")) {
      if (el.closest(`${SOLID}, .hero-sky, .sr-only`) || !el.textContent?.trim()) continue;
      range.selectNodeContents(el);
      const r = range.getBoundingClientRect();
      if (r.width > 4) calm.push({ left: r.left, right: r.right, top: r.top + y0, bottom: r.bottom + y0 });
    }

    // The title's letters, the clouds, the boat, the waterline, the weed and the logo.
    const letters = Array.from(document.querySelectorAll<HTMLElement>("[data-letter]"));
    if (letters.length !== glyphs.length || letters.some((el, i) => glyphs[i]?.el !== el)) glyphs = letters.map((el, i) => ({ el, body: makeLetter(i), x: 0, y: 0 }));
    for (const g of glyphs) {
      const b = place(g.el);
      g.x = (b.left + b.right) / 2;
      g.y = (b.top + b.bottom) / 2;
    }
    const cloudEls = Array.from(document.querySelectorAll<SVGElement>(".cloud"));
    clouds = cloudEls.map((el) => {
      const c = clouds.find((o) => o.el === el) ?? { el, x: { x: 0, v: 0 }, y: { x: 0, v: 0 }, cx: 0, cy: 0, r: 0 };
      const r = el.getBoundingClientRect();
      c.cx = (r.left + r.right) / 2 - c.x.x;
      c.cy = (r.top + r.bottom) / 2 + y0 - c.y.x;
      c.r = r.width / 2;
      return c;
    });
    const skyEl = document.querySelector<HTMLCanvasElement>("canvas[data-sea-sky]");
    if (!skyEl || !skyBox) {
      sky = null;
      flakes = [];
    } else {
      const sw = skyBox.clientWidth, sh = skyBox.clientHeight;
      if (sky?.el !== skyEl || sky.w !== sw || sky.h !== sh) {
        skyEl.width = Math.ceil(sw / PX);
        skyEl.height = Math.ceil(sh / PX);
        const c = skyEl.getContext("2d")!;
        c.imageSmoothingEnabled = false;
        const hero = skyBox.matches(".hero-sky");
        sky = { el: skyEl, ctx: c, hero, top: 0, w: sw, h: sh, base: sh - (hero ? 17 : 12), line: new Waterline(sw, hero ? 5 : 3) };
        flakes = falls ? Array.from({ length: Math.round((hero ? 34 : 12) * Math.min(1, sw / 1100)) }, () => ({ x: rand() * sw, y: rand() * sh, vx: 0, vy: 30, angle: rand() * 6, seed: rand() * 6 })) : [];
      }
      sky.top = place(skyBox).top;
    }
    const boatEl = document.querySelector<HTMLElement>(".hero-boat");
    if (!boatEl || !sky) boat = null;
    else {
      const at = boatEl.offsetLeft + boatEl.offsetWidth / 2;
      if (boat?.el !== boatEl) boat = { el: boatEl, hull: { x: 0, y: -90, vx: 40, vy: 0, angle: -6, spin: 0, wet: false }, at, half: boatEl.offsetWidth * 0.36, rest: 0 };
      boat.at = at;
      boat.half = boatEl.offsetWidth * 0.36;
      boat.rest = sky.base - (boatEl.offsetTop + boatEl.offsetHeight);
    }
    const weedEl = document.querySelector<HTMLCanvasElement>("canvas[data-sea-weed]");
    if (!weedEl) weed = null;
    else {
      const ww = weedEl.clientWidth, wh = weedEl.clientHeight;
      if (weed?.el !== weedEl || weed.w !== ww) {
        weedEl.width = Math.ceil(ww / PX);
        weedEl.height = Math.ceil(wh / PX);
        const c = weedEl.getContext("2d")!;
        c.imageSmoothingEnabled = false;
        const n = Math.max(7, Math.round(ww / 62));
        const ropes = Array.from({ length: n }, (_, i) => {
          const x = ((i + 0.25 + rand() * 0.5) / n) * ww;
          return { rope: makeRope(x, wh, 6 + Math.floor(rand() * 7), 8, true), x, light: i % 3 === 1 };
        });
        weed = { el: weedEl, ctx: c, top: 0, w: ww, h: wh, ropes };
      }
      weed.top = place(weedEl.parentElement as HTMLElement).top;
    }
    gaugeShows = !!gauge && gauge.offsetWidth > 0;
    pageHeight = root.scrollHeight;
    const logo = document.querySelector<HTMLElement>("[data-spin]");
    if (logo && clover?.el !== logo) clover = { el: logo, spin: { x: 0, v: 0 } };

    // Good news and problems that have just appeared on the page.
    for (const el of document.querySelectorAll<HTMLElement>('[data-moment], main [role="alert"]')) {
      if (told.has(el)) continue;
      told.add(el);
      const box = el.getBoundingClientRect();
      if (!box.width) continue;
      if (el.dataset.moment === "celebrate") celebrate(box);
      else if (!first && !el.dataset.moment) jolt(el);
    }
    first = false;
    solidsChanged();
  }

  function solidsChanged() {
    const list: Box[] = [];
    for (const b of blocks.values()) {
      const top = b.box.top - scroll, bottom = b.box.bottom - scroll;
      if (bottom > -60 && top < h + 60) list.push({ left: b.box.left, right: b.box.right, top, bottom });
    }
    sea.solids = list;
    sea.words = calm.filter((c) => c.bottom > scroll - 40 && c.top < scroll + h + 40).map((c) => ({ left: c.left, right: c.right, top: c.top - scroll, bottom: c.bottom - scroll }));
    if (!field) return;
    const up = scroll - origin * cell; // how far the grid's top sits above the window
    const cells = list.map((s) => ({ left: s.left / cell, right: s.right / cell, top: (s.top + up) / cell, bottom: (s.bottom + up) / cell }));
    const water = (topPage - origin * cell) / cell, bed = (floorPage - origin * cell) / cell;
    if (water > 0) cells.push({ left: 0, right: field.cols, top: 0, bottom: water });
    if (bed < field.rows) cells.push({ left: 0, right: field.cols, top: bed, bottom: field.rows });
    field.setSolids(cells);
  }

  // ───────────── What people do ─────────────
  const pushWater = (x: number, y: number, radius: number, strength: number) => field?.push(x / cell, (y + scroll - origin * cell) / cell, Math.max(1.6, radius / cell), strength);
  function ping(x: number, y: number, strength = 1.7) {
    pushWater(x, y, 26, strength);
    if (rings.length < 5) rings.push({ x, y, age: 0 });
  }
  function throwBits(list: Bit[]) {
    if (tier < 2) list = list.filter((_, i) => i % 2 === 0);
    bits = bits.concat(list).slice(-420);
    front.hidden = false;
  }
  function celebrate(box: DOMRect | Box) {
    const mid = (box.left + box.right) / 2, y = Math.min(h - 40, Math.max(80, box.bottom));
    throwBits(burst("celebrate", mid, y, rand, Math.min(260, box.right - box.left)));
    ping(mid, y);
    if (jelly) jelly.beat = 0;
    if (sub) sub.roll = 1;
    for (let i = 0; i < 16; i++) bubbles.push(makeBubble(rand() * w, h + rand() * 60, 2 + rand() * 6, rand));
  }
  function jolt(el: Element) {
    const b = blocks.get(el.closest<HTMLElement>(SOLID) as HTMLElement);
    if (!b) return;
    b.body.x.v += b.body.heavy ? 130 : 260;
    b.body.glow.v += 6;
    pushWater(b.box.left - 14, (b.box.top + b.box.bottom) / 2 - scroll, 40, 1);
    pushWater(b.box.right + 14, (b.box.top + b.box.bottom) / 2 - scroll, 40, -1);
  }
  const wake = () => {
    lastInput = performance.now();
    if (state === "asleep") {
      say("live");
      last = 0;
    }
    if (!frame && state === "live") frame = requestAnimationFrame(tick);
  };
  const blockAt = (x: number, y: number) => {
    for (const b of blocks.values()) if (inside(b.box, x, y + scroll)) return b;
    return null;
  };

  const onMove = (e: PointerEvent) => {
    wake();
    const now = performance.now();
    const dt = Math.max(0.004, Math.min(0.1, (now - mouse.at) / 1000));
    if (mouse.here) {
      const vx = (e.clientX - mouse.x) / dt, vy = (e.clientY - mouse.y) / dt;
      mouse.vx += (Math.max(-3000, Math.min(3000, vx)) - mouse.vx) * 0.4;
      mouse.vy += (Math.max(-3000, Math.min(3000, vy)) - mouse.vy) * 0.4;
      const water = topPage - scroll;
      if (sky && !held) {
        const crossed = mouse.y < water !== e.clientY < water;
        const near = Math.abs(e.clientY - water) < 24;
        if (crossed || near) sky.line.splash(e.clientX, Math.max(-420, Math.min(420, mouse.vy * (crossed ? 0.5 : 0.12) + Math.abs(mouse.vx) * 0.05)), crossed ? 26 : 16);
        if (crossed && Math.abs(mouse.vy) > 260) throwBits(burst("splash", e.clientX, water - 4, rand, 20));
      }
      if (e.clientY > water && !held) {
        const speed = Math.hypot(mouse.vx, mouse.vy);
        const far = Math.hypot(e.clientX - mouse.x, e.clientY - mouse.y);
        const dots = Math.min(6, 1 + Math.floor(far / 18));
        for (let i = 1; i <= dots; i++) pushWater(mouse.x + ((e.clientX - mouse.x) * i) / dots, mouse.y + ((e.clientY - mouse.y) * i) / dots, 15, Math.min(0.42, 0.05 + speed / 5200) / Math.sqrt(dots));
        if (speed > 900 && rand() < 0.35 && bubbles.length < 60) bubbles.push(makeBubble(e.clientX, e.clientY, 2 + rand() * 3, rand));
      }
    }
    mouse.x = e.clientX;
    mouse.y = e.clientY;
    mouse.at = mouse.moved = now;
    mouse.here = true;
  };
  const onLeave = (e: PointerEvent) => {
    if (e.type === "pointerup" && e.pointerType === "mouse") return void (held = null);
    held = null;
    mouse.here = false;
  };
  const onDown = (e: PointerEvent) => {
    wake();
    const x = e.clientX, y = e.clientY;
    mouse.x = x; mouse.y = y; mouse.at = mouse.moved = performance.now(); mouse.here = true;
    if (e.pointerType !== "mouse") mouse.vx = mouse.vy = 0;
    const on = e.target instanceof Element ? e.target : null;
    if (boat && on && boat.el.contains(on)) {
      held = { dx: x - boat.hull.x, dy: y - boat.hull.y };
      return;
    }
    const press = on?.closest("a, button, label, input, select, textarea, summary");
    if (press?.matches(".btn, button")) throwBits(burst("press", x, y, rand, 26));
    else if (press && (press.matches("[type=checkbox], [type=radio]") || press.querySelector("[type=checkbox], [type=radio]"))) throwBits(burst("tick", x, y, rand));
    const b = blockAt(x, y);
    if (b) {
      // Pressing a block dunks it: the water it moves goes out from its edges.
      if (!on?.closest(TYPING)) {
        b.body.y.v += b.body.heavy ? 55 : 190;
        if (b.hang) b.hang.v += (x - (b.box.left + b.box.right) / 2) * 0.2;
        const half = (b.box.right - b.box.left) / 2;
        for (const side of [-1, 1]) pushWater((b.box.left + b.box.right) / 2 + side * (half + 12), y, 26, 0.6);
        pushWater(x, b.box.bottom - scroll + 12, 30, 0.7);
      }
      return;
    }
    const water = topPage - scroll;
    if (y < water) {
      const g = glyphs.find((l) => Math.hypot(l.x - x, l.y - scroll - y) < 46);
      if (g) {
        g.body.y.v -= 760;
        g.body.turn.v += (rand() < 0.5 ? -1 : 1) * (500 + rand() * 500);
      }
      const c = clouds.find((o) => Math.abs(o.cx + o.x.x - x) < o.r && Math.abs(o.cy + o.y.x - scroll - y) < 34);
      if (c && sky) {
        c.y.v -= 160;
        for (const f of flakes.slice(0, 12)) { f.x = x + (rand() - 0.5) * c.r * 1.4; f.y = y - (sky.top - scroll) + rand() * 16; f.vy = 60; }
      }
      return;
    }
    ping(x, y);
    if (!press) {
      for (let i = 0; i < 5; i++) crumbs.push({ x: x + (rand() - 0.5) * 34, y: y + (rand() - 0.5) * 14, vy: -20, age: 0 });
      crumbs = crumbs.slice(-40);
      if (sub && Math.hypot(sub.x - x, sub.y - y) < 60) sub.roll = 1;
      nextPing = 0.45; // the sub answers
    }
    for (let i = 0; i < 4; i++) bubbles.push(makeBubble(x + (rand() - 0.5) * 20, y, 2 + rand() * 4, rand));
  };
  const onFocus = (e: FocusEvent) => {
    wake();
    const el = e.target instanceof Element ? e.target : null;
    const b = el && blocks.get(el.closest<HTMLElement>(SOLID) as HTMLElement);
    if (b) b.body.glow.v += 9; // the block being used lights up for a moment
  };
  const onTip = (e: DeviceOrientationEvent) => {
    if (sky && e.gamma !== null) sky.line.tip = Math.max(-30, Math.min(30, e.gamma));
  };

  // ───────────── Each frame ─────────────
  function tick(now: number) {
    frame = 0;
    if (state !== "live") return;
    const since = called ? now - called : 16.7; // between the browser's own frames, drawn or not
    called = now;
    if (judge(since, now)) return;
    const interval = last ? now - last : 16.7;
    if (tier === 1 && pace.beat < 22 && (skip = !skip)) return void (frame = requestAnimationFrame(tick)); // 30 a second is enough
    const dt = Math.min(0.1, Math.max(0.001, interval / 1000));
    last = now;
    const begun = performance.now();
    sea.t += dt;

    // The page scrolled: the water and everything in it goes with it.
    const y = window.scrollY, moved = y - scroll;
    scroll = y;
    scrollV += (Math.max(-6000, Math.min(6000, moved / dt)) - scrollV) * Math.min(1, dt * 14);
    if (moved) {
      for (const f of fish) f.y -= moved;
      for (const b of bubbles) b.y -= moved;
      for (const c of crumbs) c.y -= moved;
      for (const r of rings) r.y -= moved;
      for (const s of specks) s.y = wrap(s.y - moved * s.near, h);
      for (const b of bits) if (b.resting) b.y -= moved;
      if (sub) sub.y -= moved * 0.75;
      if (jelly) { jelly.y -= moved * 0.85; for (const a of jelly.arms) for (let i = 0; i < a.x.length; i++) { a.y[i]! -= moved * 0.85; a.py[i]! -= moved * 0.85; } }
      if (field) {
        const row = Math.floor(scroll / cell);
        if (row !== origin) { field.shiftRows(row - origin); origin = row; }
      }
      if (sky && scroll < topPage) sky.line.splash(rand() * sky.w, Math.max(-60, Math.min(60, moved * 1.2)), 60);
    }
    if (dirty ? now - measured > 120 : now - measured > 1500) measure(now);
    else if (moved) solidsChanged();
    if (root.dataset.sea === "off") return idle();

    sea.top = topPage - scroll;
    sea.floor = floorPage - scroll;
    if (now - mouse.moved > 50) { mouse.vx *= 0.86; mouse.vy *= 0.86; }
    const swimming = mouse.here && mouse.y > sea.top && !sea.solids.some((s) => inside(s, mouse.x, mouse.y));
    sea.pointer = swimming ? { x: mouse.x, y: mouse.y, vx: mouse.vx, vy: mouse.vy } : null;

    stock();
    if (field) {
      stepsOwed = Math.min(4, stepsOwed + dt * RIPPLE_STEPS_PER_SECOND);
      while (stepsOwed >= 1) { stepsOwed--; if (field.energy > 0) field.step(); }
    }
    const wave = (x: number, wy: number) => field ? field.at(x / cell, (wy + scroll - origin * cell) / cell) : 0;
    stepFish(fish, dt, sea, crumbs);
    stepSpecks(specks, dt, sea, wave);
    crumbs = stepCrumbs(crumbs, dt, sea);
    bubbles = stepBubbles(bubbles, dt, sea, (b, atSurface) => {
      if (atSurface) sky?.line.splash(b.x, -b.r * 14, 12);
      else pushWater(b.x, b.y + 8, 12, 0.18);
    });
    if (sub) {
      stepSub(sub, dt, sea, (now - mouse.moved) / 1000);
      if (sub.thrust > 0.55 && rand() < dt * 9 && bubbles.length < 60) bubbles.push(makeBubble(sub.x - sub.facing * 30, sub.y + 4, 1.5 + rand() * 2, rand));
      nextPing -= dt;
      if (nextPing <= 0) {
        nextPing = 11 + rand() * 6;
        if (sub.x > 0 && sub.x < w && sub.y > 0 && sub.y < h) ping(sub.x, sub.y, 0.8);
      }
    }
    if (jelly) stepJelly(jelly, dt, sea);
    rings = rings.filter((r) => (r.age += dt) < 1.5);
    nextBubble -= dt;
    if (nextBubble <= 0 && bubbles.length < 44) {
      nextBubble = (tier === 3 ? 0.4 : 0.9) + rand() * 0.8;
      bubbles.push(makeBubble(30 + rand() * (w - 60), Math.min(h + 10, sea.floor), 1.5 + rand() * rand() * 7, rand));
    }

    moveBlocks(dt);
    moveSky(dt, now);
    moveWeed(dt);
    moveGauge(dt);
    draw();
    if (bits.length) {
      bits = stepBits(bits, dt, w, h, sea.solids);
      drawBits();
      if (!bits.length) front.hidden = true;
    }

    work += (performance.now() - begun - work) * 0.08;
    if (now - lastInput > SLEEP_AFTER && !bits.length) {
      say("asleep");
      return;
    }
    frame = requestAnimationFrame(tick);
  }

  /** The right number of everything for this window and computer. */
  function stock() {
    const room = Math.min(1, (w * h) / 900_000) * (w < 700 ? 0.7 : 1);
    const wantFish = Math.round([0, 5, 9, 14][tier]! * Math.max(0.45, room));
    if (fish.length < wantFish) fish = fish.concat(makeFish(wantFish - fish.length, sea));
    else if (fish.length > wantFish) fish.length = wantFish;
    const wantSpecks = Math.round([0, 0, 36, 74][tier]! * Math.max(0.5, room));
    if (specks.length < wantSpecks) specks = specks.concat(makeSpecks(wantSpecks - specks.length, sea));
    else if (specks.length > wantSpecks) specks.length = wantSpecks;
    sub ??= makeSub(sea);
    if (tier >= 2) jelly ??= makeJelly(sea, w < 700 ? 17 : 24);
    else jelly = null;
  }

  function moveBlocks(dt: number) {
    const typing = document.activeElement?.matches(TYPING) ? document.activeElement : null;
    const up = scroll - origin * cell;
    for (const b of blocks.values()) {
      const top = b.box.top - scroll, bottom = b.box.bottom - scroll;
      if (bottom < -80 || top > h + 40) continue; // off screen: leave it as it is
      if (!b.seen) b.seen = true;
      if (typing && b.el.contains(typing)) { settle(b); continue; }
      const here = mouse.here && mouse.x > b.box.left && mouse.x < b.box.right && mouse.y > top && mouse.y < bottom;
      const push = field && field.energy > 0
        ? pressureOn(field, { left: b.box.left / cell, right: b.box.right / cell, top: (top + up) / cell, bottom: (bottom + up) / cell })
        : { x: 0, y: 0, turn: 0 };
      const dx = Math.max(b.box.left - mouse.x, 0, mouse.x - b.box.right), dy = Math.max(top - mouse.y, 0, mouse.y - bottom);
      const near = mouse.here ? Math.max(0, 1 - Math.hypot(dx, dy) / 130) : 0;
      const lit = Math.min(1, near * 0.9 + (Math.abs(push.x) + Math.abs(push.y)) * 3.5);
      const moving = stepAfloat(b.body, dt, {
        push, scroll: scrollV, glow: lit < 0.05 ? 0 : lit,
        pointer: here ? { x: ((mouse.x - b.box.left) / (b.box.right - b.box.left) - 0.5) * b.tipBy, y: ((mouse.y - top) / (bottom - top) - 0.5) * b.tipBy } : null,
      });
      if (b.hang) stepPendulum(b.hang, dt, here);
      const swinging = b.hang && (Math.abs(b.hang.x) > 0.03 || Math.abs(b.hang.v) > 0.3);
      if (!moving && !swinging) { settle(b); continue; }
      const s = b.el.style, o = b.body;
      const turn = o.turn.x + (b.hang?.x ?? 0);
      s.transform = o.heavy && !b.hang
        ? `translate3d(${o.x.x.toFixed(2)}px, ${o.y.x.toFixed(2)}px, 0)`
        : `perspective(900px) translate3d(${o.x.x.toFixed(2)}px, ${o.y.x.toFixed(2)}px, 0) rotateX(${o.tipX.x.toFixed(2)}deg) rotateY(${o.tipY.x.toFixed(2)}deg) rotate(${turn.toFixed(3)}deg)`;
      if (b.hang) s.transformOrigin = "50% 0";
      s.willChange = "transform";
      const shine = Math.round(Math.max(0, Math.min(1, o.glow.x)) * 25) / 25;
      if (shine !== b.shine) { b.shine = shine; s.setProperty("--glow", String(shine)); }
      if (near > 0) {
        s.setProperty("--gx", `${Math.round(mouse.x - b.box.left)}px`);
        s.setProperty("--gy", `${Math.round(mouse.y - top)}px`);
      }
      b.moved = true;
    }
  }
  /** Puts a block exactly back where the layout has it. */
  function settle(b: Block) {
    if (!b.moved) return;
    for (const p of ["transform", "transform-origin", "will-change", "--glow", "--gx", "--gy"]) b.el.style.removeProperty(p);
    if (!b.el.getAttribute("style")) b.el.removeAttribute("style");
    for (const k of ["x", "y", "turn", "tipX", "tipY", "glow"] as const) b.body[k].x = b.body[k].v = 0;
    if (b.hang) b.hang.x = b.hang.v = 0;
    b.moved = false;
    b.shine = 0;
  }

  function moveSky(dt: number, now: number) {
    if (clover) {
      const c = clover.spin;
      if (scroll < 200) {
        c.v += scrollV * dt * 0.6;
        spring(c, 0, dt, 6, 0.16);
        const r = Math.abs(c.x) < 0.05 && Math.abs(c.v) < 0.5 ? "" : `${c.x.toFixed(1)}deg`;
        if (clover.el.style.rotate !== r) clover.el.style.rotate = r;
      }
    }
    if (!sky || scroll > sky.top + sky.h + 40) return;
    const { line } = sky;
    line.step(dt);
    for (const g of glyphs) {
      const dx = g.x + g.body.x.x - mouse.x, dy = g.y - scroll + g.body.y.x - mouse.y;
      const d = Math.hypot(dx, dy) || 1;
      const quick = Math.min(1, Math.hypot(mouse.vx, mouse.vy) / 900);
      const shove = mouse.here && !held && d < 120 ? { x: ((dx / d) * 2400 * quick + mouse.vx * 2.2) * (1 - d / 120), y: ((dy / d) * 2400 * quick + mouse.vy * 2.2) * (1 - d / 120) } : null;
      stepLetter(g.body, dt, shove);
      const b = g.body;
      const bob = Math.sin(sea.t * 1.6 + g.x * 0.011) * 1.6;
      g.el.style.transform = `translate3d(${b.x.x.toFixed(2)}px, ${(b.y.x + bob).toFixed(2)}px, 0) rotate(${b.turn.x.toFixed(2)}deg)`;
    }
    for (const c of clouds) {
      const dx = c.cx + c.x.x - mouse.x, dy = c.cy + c.y.x - scroll - mouse.y;
      const d = Math.hypot(dx, dy * 1.6) || 1;
      if (mouse.here && d < c.r + 50) {
        const near = 1 - d / (c.r + 50);
        c.x.v += ((dx / d) * 420 + mouse.vx * 0.9) * near * dt;
        c.y.v += ((dy / d) * 260 + mouse.vy * 0.7) * near * dt;
      }
      spring(c.x, 0, dt, 1.5, 0.45);
      spring(c.y, 0, dt, 2, 0.4);
      c.el.style.translate = Math.abs(c.x.x) + Math.abs(c.y.x) < 0.1 ? "" : `${c.x.x.toFixed(1)}px ${c.y.x.toFixed(1)}px`;
    }
    for (const f of flakes) {
      f.vx += (Math.sin(sea.t * 0.8 + f.seed) * 16 - 8 - f.vx) * 1.4 * dt;
      f.vy += (38 + (f.seed % 2) * 14 - f.vy) * 1.4 * dt;
      const dx = f.x - mouse.x, dy = f.y - (mouse.y - (sky.top - scroll));
      const d = Math.hypot(dx, dy);
      if (mouse.here && d < 90) {
        f.vx += mouse.vx * (1 - d / 90) * 3 * dt;
        f.vy += mouse.vy * (1 - d / 90) * 3 * dt;
      }
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      f.angle += (f.vx * 0.05 + 0.6) * dt;
      if (f.y > sky.base + line.at(f.x)) {
        line.splash(f.x, 16, 9);
        f.y = -6 - rand() * 40;
        f.x = rand() * sky.w;
      }
      if (f.x < -8) f.x = sky.w + 6; else if (f.x > sky.w + 8) f.x = -6;
    }
    if (boat) {
      const at = held ? { x: mouse.x - held.dx, y: mouse.y - held.dy } : null;
      const hit = stepHull(boat.hull, dt, line, boat.at, boat.half, at);
      if (hit > 0) {
        line.splash(boat.at + boat.hull.x, Math.min(520, hit * 1.1), boat.half + 10);
        if (hit > 150) {
          throwBits(burst("splash", boat.at + boat.hull.x, sky.top + sky.base - scroll, rand, boat.half * 2));
          pushWater(boat.at + boat.hull.x, topPage - scroll + 20, 34, Math.min(1.6, hit / 420));
        }
      }
      boat.el.style.transform = `translate3d(${boat.hull.x.toFixed(2)}px, ${(boat.hull.y + boat.rest).toFixed(2)}px, 0) rotate(${boat.hull.angle.toFixed(2)}deg)`;
      const now = held ? "yes" : "no";
      if (boat.el.dataset.held !== now) boat.el.dataset.held = now;
    }
    drawSky(now);
  }

  function drawSky(now: number) {
    if (!sky || scroll > sky.top + sky.h) return;
    const { ctx: c, line } = sky;
    const cw = sky.el.width, ch = sky.el.height;
    c.clearRect(0, 0, cw, ch);
    if (falls) {
      c.globalAlpha = 0.95;
      for (const f of flakes) {
        c.save();
        c.translate(f.x / PX, f.y / PX);
        if (falls !== art.flake) c.rotate(f.angle);
        c.drawImage(falls, -falls.width / 2, -falls.height / 2);
        c.restore();
      }
      c.globalAlpha = 1;
    }
    // The front wave, in steps like the main site's.
    c.fillStyle = WAVE_COLOUR[sky.hero ? "hero" : "shore"];
    const step = COLUMN / PX;
    const tops: number[] = [];
    for (let x = 0; x <= cw; x += step) {
      const y = Math.round((sky.base + line.at(x * PX)) / PX);
      tops.push(y);
      c.fillRect(x, y, step, ch - y);
    }
    c.fillStyle = "#cff6ff";
    tops.forEach((y, i) => c.fillRect(i * step, y, step, 1));
    c.fillStyle = "rgb(207 246 255 / 0.35)";
    tops.forEach((y, i) => { if ((i + Math.floor(now / 260)) % 7 < 2) c.fillRect(i * step, y + 3, step, 1); });
  }

  function moveWeed(dt: number) {
    if (!weed) return;
    const top = weed.top - scroll;
    if (top > h || top + weed.h < 0) return;
    const c = weed.ctx;
    c.clearRect(0, 0, weed.el.width, weed.el.height);
    const mx = mouse.x, my = mouse.y - top;
    for (const s of weed.ropes) {
      stepRope(s.rope, dt, { x: s.x, y: weed.h + 2 }, (x, y, i) => {
        // The current comes and goes in long gusts that travel along the floor, and curls each frond.
        const gust = Math.sin(sea.t * 0.7 - s.x * 0.0052) + 0.5 * Math.sin(sea.t * 0.31 - s.x * 0.0021);
        let ax = gust * 95 + Math.sin(sea.t * 2.1 - s.x * 0.011 - i * 0.75) * 74 * (i / s.rope.x.length);
        let ay = -120 - scrollV * 0.12;
        const dx = x - mx, dy = y - my;
        const d = Math.hypot(dx, dy) || 1;
        if (mouse.here && d < 74) {
          const near = 1 - d / 74;
          ax += ((dx / d) * 1500 + mouse.vx * 2.6) * near;
          ay += ((dy / d) * 500 + mouse.vy * 1.2) * near;
        }
        return [ax, ay];
      });
      const { x, y } = s.rope;
      for (let i = 0; i < x.length; i++) {
        c.fillStyle = s.light ? "#2c8a5f" : "#1c6b4e";
        const cx = Math.round(x[i]! / PX), cy = Math.round(y[i]! / PX);
        c.fillRect(cx - 1, cy - 2, 3, 5);
        if (i > 0 && i % 2 === 0) c.fillRect(cx + (i % 4 ? 2 : -4), cy, 3, 1);
        if (i === x.length - 1) { c.fillStyle = "#7ee08a"; c.fillRect(cx, cy - 3, 1, 2); }
      }
    }
    // The crab walks its patch, and scuttles and hops when the pointer comes close.
    const cx = crab.x * weed.w;
    const away = mouse.here && Math.hypot(cx - mx, weed.h - 10 - my) < 90 ? Math.sign(cx - mx) || 1 : 0;
    if (away && crab.fright <= 0) { crab.vy = -210; crab.fright = 1.2; }
    crab.fright = Math.max(0, crab.fright - dt);
    const want = away ? away * 190 : Math.sin(sea.t * 0.23) > 0.2 ? 15 : Math.sin(sea.t * 0.23) < -0.4 ? -15 : 0;
    crab.v += (want - crab.v) * 5 * dt;
    crab.vy += 720 * dt;
    crab.y = Math.min(0, crab.y + crab.vy * dt);
    if (crab.y === 0) crab.vy = 0;
    crab.x += (crab.v * dt) / weed.w;
    if (crab.x < 0.04 || crab.x > 0.96) { crab.x = Math.max(0.04, Math.min(0.96, crab.x)); crab.v *= -1; }
    const step = Math.abs(crab.v) > 4 ? Math.round(Math.sin(sea.t * Math.min(26, Math.abs(crab.v) * 0.5))) : 0;
    c.drawImage(art.crab, Math.round(cx / PX) - 6, Math.round((weed.h + crab.y) / PX) - 7 + Math.min(0, step));
  }

  function moveGauge(dt: number) {
    if (!gauge || !gaugeShows) return;
    const depth = Math.max(0, scroll + h * 0.5 - topPage) / 90;
    const most = Math.max(1, pageHeight - h);
    spring(needle, Math.max(0, Math.min(1, scroll / most)), dt, 7, 0.38);
    const at = needle.x.toFixed(3);
    if (gauge.style.getPropertyValue("--at") !== at) gauge.style.setProperty("--at", at);
    const words = `${depth.toFixed(1)} m`;
    const label = gauge.querySelector("b");
    if (label && label.textContent !== words) label.textContent = words;
  }

  // ───────────── Drawing the water ─────────────
  function drawField() {
    if (!field || !pixels) return;
    const { cols, rows, height } = field;
    const from = Math.max(0, Math.floor((topPage - origin * cell) / cell));
    const to = Math.min(rows, Math.ceil((floorPage - origin * cell) / cell));
    ink.fill(0);
    const ax = Math.floor(sea.t * 3.1), ay = Math.floor(sea.t * 1.3), bx = Math.floor(-sea.t * 2.3), by = Math.floor(sea.t * 2.1);
    for (let y = from; y < to; y++) {
      const row = y * cols, page = y + origin;
      const deep = (page * cell - topPage) / 1500;
      const sun = Math.max(0.3, 1 - deep) * 34;
      for (let x = 0; x < cols; x++) {
        const i = row + x;
        const gx = (x > 0 ? height[i - 1]! : 0) - (x < cols - 1 ? height[i + 1]! : 0);
        const gy = (y > 0 ? height[i - cols]! : 0) - (y < rows - 1 ? height[i + cols]! : 0);
        // The wave bends the light: the net of sun lines is looked up off to one side.
        const u = x + gx * 22, v = page + gy * 22;
        const a = tile[(((v + ay) & 127) << 7) | ((u + ax) & 127)]!;
        const b = tile[(((v * 1.0 + by + 40) & 127) << 7) | ((u + bx + 64) & 127)]!;
        const net = a < b ? a : b;
        const slope = (gx + gy) * 92;
        const shade = 48 + ((net * sun) >> 8) + slope;
        ink[i] = shades[shade < 0 ? 0 : shade > 127 ? 127 : shade | 0]!;
      }
    }
    gctx!.putImageData(pixels, 0, 0);
    ctx!.drawImage(grid, 0, (origin * cell - scroll) / PX, (cols * cell) / PX, (rows * cell) / PX);
  }

  function draw() {
    const c = ctx!;
    const cw = back.width, ch = back.height;
    c.clearRect(0, 0, cw, ch);
    if (sea.top > h) return;
    drawField();
    for (const r of rings) {
      c.strokeStyle = `rgb(120 235 255 / ${(0.5 * (1 - r.age / 1.5) ** 2).toFixed(3)})`;
      c.lineWidth = 1;
      c.beginPath();
      c.arc(r.x / PX, r.y / PX, 6 + r.age * 190, 0, Math.PI * 2);
      c.stroke();
    }
    if (jelly) drawJelly(jelly);
    for (const s of specks) {
      if (s.y < sea.top) continue;
      c.fillStyle = s.light > 0.12 ? `rgb(120 240 255 / ${(0.25 + s.light * 0.75).toFixed(2)})` : "rgb(159 216 245 / 0.28)";
      c.fillRect((s.x / PX) | 0, (s.y / PX) | 0, s.light > 0.5 ? 2 : 1, s.light > 0.5 ? 2 : 1);
    }
    c.fillStyle = "#ffd166";
    for (const f of crumbs) c.fillRect((f.x / PX) | 0, (f.y / PX) | 0, 2, 2);
    for (const f of fish) {
      const frames = art.fish[f.kind]!;
      const speed = Math.hypot(f.vx, f.vy);
      const img = frames[Math.sin(sea.t * (6 + speed * 0.09) + f.seed) > 0 ? 1 : 0]!;
      c.save();
      c.translate(f.x / PX, f.y / PX);
      const dir = f.vx < 0 ? -1 : 1;
      c.scale(dir, 1);
      c.rotate(Math.max(-0.6, Math.min(0.6, Math.atan2(f.vy, Math.abs(f.vx) + 20))));
      const k = f.size === 2 ? 1.5 : 1;
      c.drawImage(img, (-img.width / 2) * k, (-img.height / 2) * k, img.width * k, img.height * k);
      c.restore();
    }
    for (const b of bubbles) {
      const img = art.bubbles[Math.max(0, Math.min(5, Math.round(b.r / PX) - 1))]!;
      c.drawImage(img, b.x / PX - img.width / 2, b.y / PX - img.height / 2);
    }
    if (sub) drawSub(sub);
    // Fade the sea behind bare words, softest at the edges.
    c.globalCompositeOperation = "destination-out";
    c.fillStyle = "rgb(0 0 0 / 0.5)";
    for (const b of calm) {
      const top = b.top - scroll, bottom = b.bottom - scroll;
      if (bottom < -20 || top > h + 20) continue;
      for (const out of [26, 19, 13, 8, 4, 2]) c.fillRect((b.left - out) / PX, (top - out * 0.7) / PX, (b.right - b.left + out * 2) / PX, (bottom - top + out * 1.4) / PX);
    }
    c.globalCompositeOperation = "source-over";
  }

  function drawSub(s: Sub) {
    const c = ctx!;
    c.save();
    c.translate(s.x / PX, s.y / PX);
    const side = Math.abs(s.facing) < 0.12 ? 0.12 : s.facing;
    c.scale(side, 1);
    c.rotate(((s.tilt * Math.sign(side)) * Math.PI) / 180 + (1 - (1 - s.roll) ** 2) * Math.PI * 2);
    const beam = c.createLinearGradient(13, 0, 118, 0);
    beam.addColorStop(0, "rgb(255 232 160 / 0.5)");
    beam.addColorStop(1, "rgb(255 232 160 / 0)");
    c.fillStyle = beam;
    c.beginPath();
    c.moveTo(13, 0);
    c.lineTo(118, -30);
    c.lineTo(118, 34);
    c.lineTo(13, 4);
    c.fill();
    c.drawImage(art.sub, -14, -9);
    c.drawImage(art.lamp, 13 - 10, 2 - 10, 20, 20);
    const blade = Math.abs(Math.sin(s.prop)) * 5;
    c.fillStyle = "#9fd8f5";
    c.fillRect(-16, 1 - blade, 2, blade * 2 + 1);
    c.restore();
  }

  function drawJelly(j: Jelly) {
    const c = ctx!;
    const s = squeeze(j), r = j.size / PX;
    const wide = r * (1 - 0.28 * s), tall = r * (0.86 + 0.32 * s);
    const x = j.x / PX, y = j.y / PX;
    c.globalAlpha = 0.55 + 0.35 * s;
    c.drawImage(art.glow, x - r * 2.6, y - r * 2.7, r * 5.2, r * 5.2);
    c.globalAlpha = 1;
    j.arms.forEach((a, k) => {
      c.strokeStyle = k % 2 ? "rgb(255 143 170 / 0.75)" : "rgb(159 236 255 / 0.7)";
      c.lineWidth = 1;
      c.beginPath();
      c.moveTo(a.x[0]! / PX, a.y[0]! / PX);
      for (let i = 1; i < a.x.length; i++) c.lineTo(a.x[i]! / PX, a.y[i]! / PX);
      c.stroke();
    });
    c.beginPath();
    c.ellipse(x, y, wide, tall, 0, Math.PI, 0);
    c.quadraticCurveTo(x + wide * 0.5, y + r * 0.3, x, y + r * 0.12);
    c.quadraticCurveTo(x - wide * 0.5, y + r * 0.3, x - wide, y);
    c.fillStyle = "rgb(110 214 240 / 0.42)";
    c.fill();
    c.strokeStyle = "rgb(207 246 255 / 0.85)";
    c.stroke();
    c.fillStyle = "rgb(255 143 170 / 0.7)";
    for (const k of [-0.42, 0, 0.42]) c.fillRect(Math.round(x + k * wide) - 1, Math.round(y - tall * 0.42), 2, 2);
  }

  function drawBits() {
    const c = fx!;
    c.clearRect(0, 0, front.width, front.height);
    for (const b of bits) {
      const x = b.x / PX, y = b.y / PX;
      c.globalAlpha = Math.max(0, fade(b));
      if (b.kind === "bubble") {
        const img = art.bubbles[Math.max(0, Math.min(3, Math.round(b.size / PX) - 1))]!;
        c.drawImage(img, x - img.width / 2, y - img.height / 2);
      } else if (b.kind === "drop") {
        c.fillStyle = "#cff6ff";
        c.fillRect(x, y, Math.ceil(b.size / PX), Math.ceil(b.size / PX));
      } else if (b.kind === "spark") {
        c.fillStyle = PAPER[b.tone]!;
        c.fillRect(x - 1, y, 3, 1);
        c.fillRect(x, y - 1, 1, 3);
      } else {
        c.save();
        c.translate(x, y - (b.resting ? 1 : 0));
        c.rotate(b.angle * 0.4);
        const flat = b.resting ? 0.6 : Math.max(0.2, Math.abs(Math.cos(b.angle)));
        c.scale(1, flat);
        if (b.kind === "clover") c.drawImage(art.clover, -4, -4, 8, 9);
        else { c.fillStyle = PAPER[b.tone]!; c.fillRect(-b.size / 4, -b.size / 4, b.size / 2, b.size / 2); }
        c.restore();
      }
    }
    c.globalAlpha = 1;
  }

  // ───────────── Staying smooth ─────────────
  /** Draws less when this computer can't keep up (src/lib/sea/pace.ts), and holds still (true) when even the least is choppy. */
  function judge(since: number, now: number): boolean {
    const verdict = pace.frame(now, since, work, tier, best);
    if (verdict === "keep") return false;
    if (verdict === "stop") {
      if (chosenOn()) return false;
      rest(); // living-sea.tsx stops this engine
      return true;
    }
    tier = verdict === "least" ? 1 : tier + (verdict === "more" ? 1 : -1);
    work = 0;
    size();
    say("live");
    return false;
  }

  function idle() {
    ctx!.clearRect(0, 0, back.width, back.height);
    fx!.clearRect(0, 0, front.width, front.height);
    front.hidden = true;
    bits = [];
  }

  // ───────────── Start, stop ─────────────
  const onSize = () => {
    size();
    wake();
    if (state === "live") draw();
  };
  const onScroll = () => wake();
  const seen = new MutationObserver((list) => {
    // Our own writes (canvases, transforms) aren't news; new or removed content is.
    if (!list.some((m) => m.type === "childList" && !(m.target instanceof Element && m.target.closest("[data-sea-own]")))) return;
    dirty = true;
    if (state === "off" && !document.querySelector("[data-sea-off]")) { say("live"); last = 0; }
    if (!frame && state !== "off") wake();
  });
  const resized = new ResizeObserver(() => { dirty = true; });

  size();
  measure(performance.now());
  if (root.dataset.sea !== "off") say("live");
  const quiet = { passive: true } as const;
  window.addEventListener("resize", onSize);
  window.addEventListener("scroll", onScroll, quiet);
  window.addEventListener("pointermove", onMove, quiet);
  window.addEventListener("pointerdown", onDown, quiet);
  window.addEventListener("pointerup", onLeave, quiet);
  window.addEventListener("pointercancel", onLeave, quiet);
  document.addEventListener("pointerleave", onLeave, quiet);
  window.addEventListener("keydown", wake, quiet);
  document.addEventListener("focusin", onFocus, quiet);
  window.addEventListener("deviceorientation", onTip, quiet);
  seen.observe(document.body, { childList: true, subtree: true });
  resized.observe(document.body);
  if (state === "live") frame = requestAnimationFrame(tick);

  return {
    surge() {
      wake();
      dirty = true;
      crab.fright = 0;
      for (let i = 0; i < 26; i++) bubbles.push(makeBubble(rand() * w, h + rand() * 160, 1.5 + rand() * 6, rand));
      for (let x = 60; x < w; x += 120) pushWater(x, h - 20, 44, 0.8);
      if (clover) clover.spin.v += 620;
    },
    stop() {
      cancelAnimationFrame(frame);
      frame = 0;
      seen.disconnect();
      resized.disconnect();
      window.removeEventListener("resize", onSize);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointerup", onLeave);
      window.removeEventListener("pointercancel", onLeave);
      document.removeEventListener("pointerleave", onLeave);
      window.removeEventListener("keydown", wake);
      document.removeEventListener("focusin", onFocus);
      window.removeEventListener("deviceorientation", onTip);
      for (const b of blocks.values()) settle(b);
      for (const el of [...glyphs.map((g) => g.el), ...(boat ? [boat.el] : [])]) el.style.removeProperty("transform");
      for (const c of clouds) c.el.style.removeProperty("translate");
      clover?.el.style.removeProperty("rotate");
      idle();
      delete root.dataset.sea;
      delete root.dataset.seaTier;
    },
  };
}

const wrap = (v: number, max: number) => (((v + 4) % (max + 8)) + max + 8) % (max + 8) - 4;

/** 128 tints from deep shadow to bright foam, as the picture data wants them (premade, so drawing only looks them up). */
function makeShades(): Uint32Array {
  const little = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;
  return Uint32Array.from({ length: 128 }, (_, i) => {
    const l = (Math.round((i - 48) / 4) * 4) / 80; // in bands, like pixel art
    const [r, g, b] = l < 0 ? [2, 16, 38] : l > 0.55 ? [170, 244, 255] : [110, 205, 240];
    const a = Math.round(255 * (l < 0 ? Math.min(0.5, -l * 0.95) : Math.min(0.62, l * 0.62)));
    return little ? ((a << 24) | (b! << 16) | (g! << 8) | r!) >>> 0 : ((r! << 24) | (g! << 16) | (b! << 8) | a) >>> 0;
  });
}
