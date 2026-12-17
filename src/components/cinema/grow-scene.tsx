"use client";

import { useEffect, useRef } from "react";
import { Art } from "./art";
import type { Callout } from "./hero-sky";
import { drawBee } from "@/components/fx/draw-bee";
import { ANCHOR, BEATS, GROW_FRAMES, STRIP, beatAt, cover, growthAt, loadOrder, nearestLoaded, type Beat } from "@/lib/grow";
import { GROW_BEATS } from "@/lib/grow-beats";
import { makeBee, puff, stepBee, stepPollen, type Bee, type Grain } from "@/lib/physics/garden";
import { stepSpringWith, type SpringState } from "@/lib/spring";

/**
 * "Watch it grow", right after the hero: a Blender time-lapse of the clover growing from a seed
 * (art/blender/grow.py), seen through the glass side of a soil cut-away so the roots show too.
 * On screens with motion the section stays put while scrolling plays the growth (a spring eases
 * between frames, and neighbouring frames cross-fade); scrolling back runs it backwards. Each
 * chapter's caption lights as its part grows, a leader line reaching to it on wide screens; at the
 * end the bloom is swapped for its 8K render, pollen drifts and the bee visits (the hero's physics).
 * Only the plant changes between frames, so each frame is its strip around the plant, drawn over one
 * plate of the scene (lib/grow.ts). Frames load once the scene is on screen, coarse ones first.
 * With reduced motion, data saver or no script it is the four moments as still pictures.
 */
type Tier = "m" | "h"; // strips at 1600-wide scale, or full 2560 scale for sharp screens and phones
const PLATE: Record<Tier, number> = { m: 1600, h: 2560 };
const pad = (i: number) => String(i).padStart(3, "0");
const BLOOM = [1920, 3840, 5120, 7680];
const srcset = (ext: string) => BLOOM.map((w) => `/art/grow-bloom-${w}.${ext} ${w}w`).join(", ");
// The bloom covers the screen like the frames: as wide as the screen, or as tall (16:9) on narrower ones.
const BLOOM_SIZES = "(max-aspect-ratio: 16/9) 177.8vh, 100vw";


export function GrowScene(props: Record<Beat, Callout>) {
  const section = useRef<HTMLElement>(null);
  const framesRef = useRef<HTMLCanvasElement>(null);
  const lifeRef = useRef<HTMLCanvasElement>(null);
  const finalRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLOListElement>(null);

  useEffect(() => {
    const sec = section.current;
    const canvas = framesRef.current;
    const life = lifeRef.current;
    const final = finalRef.current;
    const list = listRef.current;
    const ctx = canvas?.getContext("2d");
    const lctx = life?.getContext("2d");
    if (!sec || !canvas || !life || !final || !list || !ctx || !lctx) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    const wide = window.matchMedia("(min-width: 64rem)");
    const items = new Map(Array.from(list.querySelectorAll<HTMLElement>("[data-beat]")).map((el) => [el.dataset.beat as Beat, el]));
    const finalImg = final.querySelector("img");
    const readout = sec.querySelector<HTMLElement>("[data-readout]");

    let ext: "avif" | "webp" = "avif"; // WebP instead if this browser can't decode the AVIF plate
    let tier: Tier | null = null;
    let plate: HTMLImageElement | null = null;
    let strips: (HTMLImageElement | null)[] = [];
    let loaded: boolean[] = [];
    let queue: number[] = [];
    let inflight = 0;
    let near = false;
    let onScreen = false;
    let frame = 0;
    let last = 0;
    let s: SpringState = { x: 0, v: 0 };
    let w = 0, h = 0, lw = 0, lh = 0, ox = 0, oy = 0, dpr = 1;
    let t = 0;
    let pollen: Grain[] = [];
    let bee: Bee | null = null;
    let lastPuff = -99;
    let wasOpen = false;
    let drawn = -1;
    let shownBeat = "";
    let gone = false;

    const span = () => sec.offsetHeight - window.innerHeight;
    const top = () => sec.getBoundingClientRect().top + window.scrollY;
    const target = () => {
      const sp = span();
      return sp > 0 ? Math.min(1, Math.max(0, (window.scrollY - top()) / sp)) : 0;
    };
    const fetchImage = (url: string) => {
      const img = new Image();
      img.decoding = "async";
      img.src = url;
      return img.decode().then(() => img);
    };

    // The plate first (AVIF, or WebP where AVIF won't decode), then strips a few at a time in lib/grow.ts's
    // order; each decoded before it's drawn.
    const pump = () => {
      if (!near || !tier || gone) return;
      const want = tier;
      if (!plate && inflight === 0 && queue.length === GROW_FRAMES) {
        inflight++;
        const url = (e: string) => `/art/grow-plate-${PLATE[want]}.${e}`;
        fetchImage(url(ext)).catch(() => {
          ext = "webp";
          return fetchImage(url(ext));
        }).then(
          (img) => {
            inflight--;
            if (want !== tier || gone) return;
            plate = img;
            drawn = -1;
            pump();
            wake();
          },
          () => inflight--,
        );
        return;
      }
      while (plate && inflight < 6 && queue.length) {
        const i = queue.shift()!;
        inflight++;
        fetchImage(`/art/grow/${want}-${pad(i)}.${ext}`).then(
          (img) => {
            inflight--;
            if (want !== tier || gone) return;
            strips[i] = img;
            loaded[i] = true;
            sec.dataset.loaded = String(loaded.filter(Boolean).length);
            if (Math.abs(i - s.x * (GROW_FRAMES - 1)) < 9) drawn = -1; // a nearer frame arrived: redraw
            pump();
            wake();
          },
          () => {
            inflight--;
            pump();
          },
        );
      }
    };

    const size = () => {
      // The picture's box (the whole stage, or its top two-thirds on tall phones, globals.css) and the life
      // layer over the whole stage; both start at the stage's top left, so they share coordinates.
      const r = canvas.getBoundingClientRect();
      const lr = life.getBoundingClientRect();
      dpr = Math.min(2, window.devicePixelRatio || 1);
      w = r.width;
      h = r.height;
      lw = lr.width;
      lh = lr.height;
      ox = r.left - lr.left;
      oy = r.top - lr.top;
      canvas.width = Math.max(1, Math.round(w * dpr));
      canvas.height = Math.max(1, Math.round(h * dpr));
      life.width = Math.max(1, Math.round(lw * dpr));
      life.height = Math.max(1, Math.round(lh * dpr));
      // Sharp screens and phones (which crop the frame to the plant and enlarge it) get the full-scale strips.
      const want: Tier = cover(w, h, 16, 9).w * (window.devicePixelRatio || 1) > 1800 ? "h" : "m";
      if (want !== tier) {
        tier = want;
        sec.dataset.tier = want;
        plate = null;
        strips = Array<HTMLImageElement | null>(GROW_FRAMES).fill(null);
        loaded = Array<boolean>(GROW_FRAMES).fill(false);
        queue = loadOrder();
        pump();
      }
      drawn = -1;
    };

    // The whole frame's rectangle on the canvas, covering it with the plant kept in view.
    const rect = () => cover(w, h, 16, 9, ANCHOR.x, ANCHOR.y);
    // A beat's point in a frame → canvas pixels.
    const beatPoint = (fi: number, beat: Beat) => {
      const at = GROW_BEATS[fi]?.[beat];
      if (!at) return null;
      const r = rect();
      return { x: ox + r.x + (at[0] / 100) * r.w, y: oy + r.y + (at[1] / 100) * r.h, r };
    };

    const drawFrames = (g: number) => {
      const f = g * (GROW_FRAMES - 1);
      const i0 = Math.floor(f);
      const i1 = Math.min(GROW_FRAMES - 1, i0 + 1);
      const k = f - i0;
      const key = Math.round(f * 20); // redraw only when the picture would change visibly
      if (key === drawn || !plate) return;
      const base = nearestLoaded(Math.round(f), loaded);
      if (base < 0) return;
      drawn = key;
      const r = rect();
      const sx = r.x + STRIP.x * r.w;
      const sw = STRIP.w * r.w;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalAlpha = 1;
      ctx.drawImage(plate, r.x, r.y, r.w, r.h);
      // Between two arrived frames, cross-fade them, so slow scrolling grows smoothly.
      const blend = loaded[i0] && loaded[i1] && i1 !== i0 && k > 0.03;
      ctx.drawImage(strips[blend ? i0 : base]!, sx, r.y, sw, r.h);
      if (blend) {
        ctx.globalAlpha = k;
        ctx.drawImage(strips[i1]!, sx, r.y, sw, r.h);
        ctx.globalAlpha = 1;
      }
      sec.dataset.frame = String(blend ? Math.round(f) : base);
    };

    // Motes of light drifting up through the lab (drawn live, so they never jump with the frames).
    // Two soft sprites, drawn once: cyan-white and the site's amber.
    const sprite = (core: string, edge: string) => {
      const c = document.createElement("canvas");
      c.width = c.height = 32;
      const g = c.getContext("2d");
      if (g) {
        const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
        grad.addColorStop(0, core);
        grad.addColorStop(0.25, edge);
        grad.addColorStop(1, "rgb(0 0 0 / 0)");
        g.fillStyle = grad;
        g.fillRect(0, 0, 32, 32);
      }
      return c;
    };
    const glow = sprite("rgb(235 255 252 / 1)", "rgb(140 245 235 / 0.5)");
    const amberGlow = sprite("rgb(255 236 200 / 1)", "rgb(240 182 74 / 0.5)");
    const motes = Array.from({ length: 26 }, (_, i) => ({ x: Math.random(), y: Math.random(), v: 0.012 + Math.random() * 0.02, s: 4 + Math.random() * 8, p: Math.random() * 6.28, amber: i % 5 === 0 }));
    const drawMotes = (dt: number) => {
      lctx.save();
      lctx.globalCompositeOperation = "lighter";
      for (const m of motes) {
        m.y -= m.v * dt;
        if (m.y < -0.05) { m.y = 1.05; m.x = Math.random(); }
        const x = (m.x + Math.sin(t * 0.4 + m.p) * 0.01) * lw;
        lctx.globalAlpha = 0.25 + 0.2 * Math.sin(t * 1.3 + m.p);
        lctx.drawImage(m.amber ? amberGlow : glow, x - m.s / 2, m.y * lh - m.s / 2, m.s, m.s);
      }
      lctx.restore();
    };

    const paint = (g: number, dt: number) => {
      drawFrames(g);
      const fi = Math.round(g * (GROW_FRAMES - 1));
      const beat = beatAt(g);
      // Measure before writing anything, so the page lays out once per frame.
      const lit = beat ? items.get(beat) : null;
      const point = beat ? beatPoint(fi, beat) : null;
      const box = lit && point && wide.matches ? life.getBoundingClientRect() : null;
      const cap = box ? lit!.querySelector("figcaption")!.getBoundingClientRect() : null;
      const key = beat ?? "seed";
      if (key !== shownBeat) {
        shownBeat = key;
        sec.dataset.beat = key;
        for (const [b, el] of items) {
          el.dataset.state = !beat ? "ahead" : b === beat ? "lit" : BEATS.indexOf(b) < BEATS.indexOf(beat) ? "past" : "ahead";
        }
      }
      // The 8K bloom: fetched once the plant is well up, shown over the last frame once it's fully open.
      if (g > 0.6 && !final.dataset.load) final.dataset.load = "1";
      const crisp = g >= 0.995 && !!finalImg?.complete && (finalImg.naturalWidth ?? 0) > 0;
      if (crisp && !final.dataset.on) final.dataset.on = "1";
      else if (!crisp && final.dataset.on) delete final.dataset.on;

      // The readout: how grown it is, in whole percent.
      const pct = String(Math.round(g * 100));
      if (sec.dataset.growth !== pct) {
        sec.dataset.growth = pct;
        if (readout) readout.textContent = `${pct}%`;
      }

      // Life over the picture: drifting motes, the leader line to the lit caption (wide screens), pollen and the bee.
      lctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      lctx.clearRect(0, 0, lw, lh);
      drawMotes(dt);
      if (box && cap && point) {
        const from = { x: cap.right - box.left + 14, y: cap.top - box.top + cap.height / 2 };
        if (point.x > from.x + 24) {
          lctx.save();
          lctx.strokeStyle = "rgb(140 245 235 / 0.85)";
          lctx.shadowColor = "rgb(80 235 220 / 0.9)";
          lctx.shadowBlur = 8;
          lctx.lineWidth = 1.3;
          lctx.beginPath();
          lctx.moveTo(from.x, from.y);
          lctx.lineTo(from.x + Math.min(60, (point.x - from.x) * 0.3), from.y);
          lctx.lineTo(point.x, point.y);
          lctx.stroke();
          lctx.fillStyle = "#e8fffb";
          lctx.beginPath();
          lctx.arc(point.x, point.y, 3.5, 0, Math.PI * 2);
          lctx.fill();
          // A ring that keeps pulsing out from the point, like a scanner locked on.
          const k = (t * 0.8) % 1;
          lctx.globalAlpha = 1 - k;
          lctx.beginPath();
          lctx.arc(point.x, point.y, 5 + k * 16, 0, Math.PI * 2);
          lctx.stroke();
          lctx.restore();
        }
      }
      // When the flower opens: a puff of pollen, and a bee comes to visit (it leaves after a while, or when
      // scrolling back closes the flower). Each opening brings them again.
      const head = beatPoint(GROW_FRAMES - 1, "bloom");
      const open = g >= 0.97 && !!head;
      if (head) {
        const flower = { x: head.x, y: head.y + 0.054 * head.r.h, r: 0.035 * head.r.w };
        if (open && !wasOpen && onScreen) {
          if (t - lastPuff > 6) {
            pollen = pollen.concat(puff(flower, 40, Math.random));
            lastPuff = t;
          }
          if (!bee) bee = makeBee(flower, lw, lh, Math.random);
        }
        if (pollen.length) pollen = stepPollen(pollen, dt, { wind: 0, rand: Math.random });
        if (bee) bee = stepBee(bee, dt, { w: lw, h: lh, flower, open, pointer: null, rand: Math.random });
      }
      wasOpen = open;
      lctx.fillStyle = "#f3d27a";
      for (const p of pollen) {
        lctx.globalAlpha = Math.min(1, p.life / 1.2) * 0.85;
        lctx.beginPath();
        lctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        lctx.fill();
      }
      lctx.globalAlpha = 1;
      if (bee) drawBee(lctx, bee, Math.max(12, 0.014 * w), t);
      if (sec.dataset.bee !== (bee ? "1" : "0")) sec.dataset.bee = bee ? "1" : "0";
    };

    const tick = (now: number) => {
      const dt = last ? Math.min((now - last) / 1000, 0.1) : 1 / 60;
      last = now;
      t += dt;
      // A spring with no overshoot follows the scroll (growth never runs backwards by itself).
      const goal = growthAt(target());
      s = stepSpringWith(s, goal, dt, 110, 1);
      if (Math.abs(s.x - goal) < 0.0004 && Math.abs(s.v) < 0.002) s = { x: goal, v: 0 };
      paint(Math.min(1, Math.max(0, s.x)), dt);
      // On screen it keeps going (the motes drift, the ring pulses); off screen it rests.
      frame = onScreen ? requestAnimationFrame(tick) : 0;
      if (!frame) last = 0;
    };
    const wake = () => {
      if (!frame && sec.dataset.mode === "scroll") frame = requestAnimationFrame(tick);
    };

    // Frames start arriving once the scene is on screen (it's right under the hero, so any sooner would
    // mean every visit fetches them); the coarse ones come first, so it can play straight away.
    const io = new IntersectionObserver(([e]) => {
      near = !!e?.isIntersecting;
      if (near) pump();
      wake();
    });
    const seen = new IntersectionObserver(([e]) => {
      onScreen = !!e?.isIntersecting;
      wake();
    });

    const layout = () => {
      cancelAnimationFrame(frame);
      frame = 0;
      last = 0;
      // Reduced motion, or a visitor saving data: the still pictures (four, instead of 96 frames and an 8K one).
      const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;
      if (!reduce.matches && !saveData) {
        sec.dataset.mode = "scroll";
        size();
        s = { x: growthAt(target()), v: 0 };
        wake();
      } else {
        delete sec.dataset.mode;
        delete final.dataset.on;
        for (const el of items.values()) delete el.dataset.state;
      }
    };
    const onScroll = () => wake();
    const ro = new ResizeObserver(() => {
      if (sec.dataset.mode !== "scroll") return;
      size();
      wake();
    });

    layout();
    io.observe(sec);
    seen.observe(canvas);
    ro.observe(canvas);
    window.addEventListener("scroll", onScroll, { passive: true });
    reduce.addEventListener("change", layout);
    finalImg?.addEventListener("load", wake);
    return () => {
      gone = true;
      cancelAnimationFrame(frame);
      io.disconnect();
      seen.disconnect();
      ro.disconnect();
      window.removeEventListener("scroll", onScroll);
      reduce.removeEventListener("change", layout);
      finalImg?.removeEventListener("load", wake);
    };
  }, []);

  return (
    <section ref={section} data-grow data-no-snow aria-labelledby="grow-title" className="grow relative">
      <div className="grow-sticky">
        {/* The time-lapse (scroll mode only): frames, the 8K bloom over the last one, the shade, then the line, pollen and bee. */}
        <div className="grow-stage" aria-hidden="true">
          <canvas ref={framesRef} className="grow-canvas" />
          <div ref={finalRef} className="grow-final">
            <picture>
              <source type="image/avif" srcSet={srcset("avif")} sizes={BLOOM_SIZES} />
              <img src="/art/grow-bloom-1920.webp" srcSet={srcset("webp")} sizes={BLOOM_SIZES} alt="" width={7680} height={4320}
                loading="lazy" decoding="async" fetchPriority="low" />
            </picture>
          </div>
          <div className="grow-shade" />
          <canvas ref={lifeRef} className="grow-life" />
        </div>
        <div className="grow-words mx-auto w-full max-w-6xl px-4 sm:px-6">
          <div className="grow-head">
            <p className="chapter-label">From one seed</p>
            <h2 id="grow-title" className="mt-3 text-[2.4rem] sm:text-[3.3rem]">Watch it grow</h2>
            <p aria-hidden="true" className="grow-hint">Scroll to grow ↓</p>
          </div>
          {/* The pod's readout (scroll mode): how grown the plant is. */}
          <p aria-hidden="true" className="grow-readout"><span>Growth</span> <b data-readout>0%</b></p>
          <ol ref={listRef} aria-label="Seed to bloom" className="grow-moments">
            {BEATS.map((b, i) => (
              <li key={b} data-beat={b} className="grow-moment">
                <figure>
                  {/* The still picture of this moment (reduced motion, no script): a frame of the time-lapse. */}
                  <Art name={`grow-${b}`} widths={[800, 1600]} width={1600} height={900} sizes="(min-width: 40rem) 36rem, 92vw" className="grow-still-box" imgClassName="grow-still" />
                  <figcaption>
                    <i className="grow-no">Stage 0{i + 1} / 04</i>
                    <b>{props[b].label}</b>
                    <span>{props[b].detail}</span>
                  </figcaption>
                </figure>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}
