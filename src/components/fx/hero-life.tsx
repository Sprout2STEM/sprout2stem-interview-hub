"use client";

import { useEffect, useRef, type RefObject } from "react";
import type { Effect, Phase } from "@/lib/sky/rules";
import { readSurfaceMap, type SurfaceMap } from "@/lib/physics/surface";
import { countFor, makeWeather, meltShape, rippleShape, stepWeather, thunderShake, type Env, type Fall, type Pointer, type Weather } from "@/lib/physics/weather";
import { dewSplash, makeBee, makeFireflies, puff, spawnDew, stepBee, stepDew, stepFireflies, stepPollen, type Bee, type Dew, type Firefly, type Grain } from "@/lib/physics/garden";
import { arcAlpha, arcPoint, HORIZON, startArc, stepArc, type Arc } from "@/lib/physics/sky-arc";
import { settled as springSettled, stepSpringWith, type SpringState } from "@/lib/spring";
import { useReducedMotion } from "./weather";
import { getTilt, subscribeTilt } from "@/lib/tilt";

/**
 * The life in the hero, on one canvas over the clover (inside the picture's 16:9 stage, so it lines
 * up with the render at every width), run by one animation loop that sleeps when nothing is moving:
 *   rain that lands on the leaves at its own depth and splashes, ripples on the ground, snow that
 *   settles and melts (src/lib/physics/weather.ts, using the Blender surface map in
 *   public/art/clover-map.png), the pointer as an umbrella, the scroll as wind, a storm's lightning
 *   and thunder shake; fireflies at night, pollen and a bee when the flower blooms, dew at dawn
 *   (garden.ts); the sun or moon arcing to a new time of day (sky-arc.ts); and the callout labels
 *   rocking on springs. Up to 60 frames a second (30, with fewer drops, if frames run long), paused
 *   off screen and in hidden tabs, absent with reduced motion. What it's running is written to data
 *   attributes a few times a second for the browser tests.
 */
const MAP_URL = "/art/clover-map.png";
/** The flower head in the 16:9 picture (fractions), open and as a bud (clover.py --crop flower). */
const FLOWER = { x: 0.8113, y: 0.3319, r: 0.036 };
const BUD = { x: 0.8113, y: 0.3415, r: 0.018 };
const DAYLIGHT: Phase[] = ["dawn", "day", "golden"];

const fallOf = (e: Effect): Fall | null => (e === "rain" || e === "drizzle" || e === "storm" || e === "snow" ? e : null);

let mapPromise: Promise<SurfaceMap | null> | null = null;
function loadMap(): Promise<SurfaceMap | null> {
  mapPromise ??= (async () => {
    try {
      const img = new Image();
      img.src = MAP_URL;
      await img.decode();
      const c = document.createElement("canvas");
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const g = c.getContext("2d", { willReadFrequently: true });
      if (!g) return null;
      g.drawImage(img, 0, 0);
      return readSurfaceMap(c.width, c.height, g.getImageData(0, 0, c.width, c.height).data);
    } catch {
      return null;
    }
  })();
  return mapPromise;
}

function glowSprite(rgb: string): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, `rgb(${rgb} / 1)`);
  grad.addColorStop(0.18, `rgb(${rgb} / 0.85)`);
  grad.addColorStop(0.45, `rgb(${rgb} / 0.25)`);
  grad.addColorStop(1, `rgb(${rgb} / 0)`);
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return c;
}

export function HeroLife({ effect, phase, bloom, depthRef, labelsRef }: {
  effect: Effect;
  phase: Phase;
  /** The flower: 0 bud … 4 full bloom (clover-bloom.tsx). */
  bloom: number;
  /** The hero's moving layer, which the thunder shakes. */
  depthRef: RefObject<HTMLElement | null>;
  /** Holds the callout labels (.callout), which rock on springs. */
  labelsRef: RefObject<HTMLElement | null>;
}) {
  const reduce = useReducedMotion();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const live = useRef({ effect, phase, bloom });
  const wake = useRef<() => void>(() => {});

  useEffect(() => {
    live.current = { effect, phase, bloom };
    wake.current();
  }, [effect, phase, bloom]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (reduce || !canvas) return;
    const context = canvas.getContext("2d");
    if (!context) return;
    const ctx = context;
    const rand = Math.random;
    const depthEl = depthRef.current;
    const firefly = glowSprite("216 255 122");
    const sunGlow = glowSprite("255 236 190");
    const moonGlow = glowSprite("214 226 245");

    let w = 0, h = 0, dpr = 1;
    let map: SurfaceMap | null = null;
    let scale = 1; // fewer drops on slow machines
    let low = false;
    let weather: Weather | null = null;
    let weatherKey = "";
    let fireflies: Firefly[] = [];
    let pollen: Grain[] = [];
    let lastPuff = -99;
    let bee: Bee | null = null;
    let dew: Dew[] = [];
    let nextDew = 0;
    let arc: Arc | null = null;
    const seen = { phase: live.current.phase, bloom: live.current.bloom };
    let mapAsked = false;
    let pointer: Pointer | null = null;
    let pointerSpeed = 0, pointerVx = 0;
    let lastMove = { x: 0, y: 0, t: 0 };
    let holding = false;
    let rect = canvas.getBoundingClientRect();
    let lastScroll = window.scrollY, scrollV = 0, wind = 0;
    let t = 0, last = 0, lastDraw = 0, raf = 0, slowFrames = 0, frames = 0, lastReport = 0;
    let shown = !document.hidden, onScreen = true;
    const wobble: { el: HTMLElement; s: SpringState; inside: boolean; r: DOMRect | null }[] = [];

    const size = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      canvas.width = Math.max(1, Math.round(w * dpr));
      canvas.height = Math.max(1, Math.round(h * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      rect = canvas.getBoundingClientRect();
      weatherKey = ""; // rebuild at the new size
      fireflies = [];
      for (const l of wobble) l.r = l.el.getBoundingClientRect();
    };

    const env = (): Env => {
      const { bloom } = live.current;
      return {
        w, h, map, wind, pointer, rand,
        bud: bloom < 4 ? { x: BUD.x * w, y: BUD.y * h, r: BUD.r * w } : null,
        daylight: DAYLIGHT.includes(live.current.phase),
      };
    };

    // What should be running now, from the sky and the flower.
    const sync = () => {
      const { effect: fx, phase: ph, bloom: bl } = live.current;
      const fall = fallOf(fx);
      const key = fall ? `${fall}:${w}:${scale}` : "";
      if (key !== weatherKey) {
        weatherKey = key;
        weather = fall && w > 0 ? makeWeather(fall, countFor(fall, w, scale), env()) : null;
      }
      if ((fall || ph === "dawn") && !mapAsked) {
        mapAsked = true;
        void loadMap().then((m) => { map = m; wakeUp(); });
      }
      const wantFlies = (ph === "night" || ph === "dusk") && fx === "none";
      if (wantFlies && !fireflies.length && w > 0) fireflies = makeFireflies(w < 700 ? 8 : 14, w, h, rand);
      if (!wantFlies) fireflies = [];
      if (ph !== seen.phase) {
        arc = startArc(seen.phase, ph);
        seen.phase = ph;
      }
      if (bl === 4 && seen.bloom < 4 && !fall) {
        if (t - lastPuff > 6) {
          pollen = pollen.concat(puff({ x: FLOWER.x * w, y: FLOWER.y * h }, 40, rand));
          lastPuff = t;
        }
        if (!bee && DAYLIGHT.includes(ph) && w > 0) bee = makeBee({ x: FLOWER.x * w, y: FLOWER.y * h, r: FLOWER.r * w }, w, h, rand);
      }
      seen.bloom = bl;
      if (ph !== "dawn" || fall) dew = [];
    };

    const labelsBusy = () => wobble.some((l) => !springSettled(l.s, 0, 0.02));
    const busy = () =>
      !!weather || fireflies.length > 0 || pollen.length > 0 || !!bee || dew.length > 0 || !!arc || labelsBusy() ||
      (live.current.phase === "dawn" && !fallOf(live.current.effect) && !!map);

    const update = (dt: number, realDt: number) => {
      t += dt;
      // The scroll's wind: a gust in the scroll's direction that dies away.
      const sy = window.scrollY;
      scrollV += ((sy - lastScroll) / Math.max(dt, 0.001) - scrollV) * 0.25;
      lastScroll = sy;
      // …and tilting the phone tips the rain.
      const target = Math.max(-600, Math.min(600, -scrollV * 0.6 + getTilt().x * 320));
      wind += (target - wind) * (1 - Math.exp(-dt / 0.4));
      pointerSpeed *= Math.exp(-dt / 0.15);
      pointerVx *= Math.exp(-dt / 0.2);
      const e = env();
      if (weather) {
        stepWeather(weather, dt, e, realDt);
        const depth = depthEl;
        const shake = weather.shakeStart !== null ? thunderShake(weather.clock - weather.shakeStart) : null;
        if (depth) {
          depth.style.setProperty("--shake-x", `${(shake?.x ?? 0).toFixed(2)}px`);
          depth.style.setProperty("--shake-y", `${(shake?.y ?? 0).toFixed(2)}px`);
        }
        if (!shake) weather.shakeStart = null;
      }
      if (fireflies.length) stepFireflies(fireflies, dt, { w, h, pointer, pointerSpeed, wind, t, rand });
      if (pollen.length) pollen = stepPollen(pollen, dt, { wind, rand });
      if (bee) bee = stepBee(bee, dt, { w, h, flower: { x: FLOWER.x * w, y: FLOWER.y * h, r: FLOWER.r * w }, open: live.current.bloom === 4, pointer, rand });
      if (live.current.phase === "dawn" && !fallOf(live.current.effect) && map) {
        nextDew -= dt;
        if (nextDew <= 0 && dew.length < 12) {
          const d = spawnDew(map, w, h, rand);
          if (d) dew.push(d);
          nextDew = 0.6;
        }
      }
      if (dew.length) {
        const r = stepDew(dew, dt, e);
        dew = r.dew;
        if (weather) for (const p of r.landed) weather.bits.push(...dewSplash(p.x, p.y, rand));
      }
      if (arc && !stepArc(arc, dt)) arc = null;
      // The labels lean against the picture's movement and rock back on a loose spring.
      const lean = Math.max(-2, Math.min(2, -pointerVx * 0.0015 + scrollV * 0.001));
      for (const l of wobble) {
        l.s = stepSpringWith(l.s, lean, dt, 90, 0.22);
        l.el.style.setProperty("--wob", `${l.s.x.toFixed(2)}deg`);
      }
    };

    const draw = () => {
      ctx.clearRect(0, 0, w, h);
      if (arc) {
        const a = arcAlpha(arc);
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, w, HORIZON * h);
        ctx.clip();
        for (const b of arc.bodies) {
          const p = arcPoint(b.s.x);
          const x = p.x * w, y = p.y * h, r = (b.body === "sun" ? 0.012 : 0.009) * w;
          ctx.globalAlpha = a * 0.9;
          ctx.drawImage(b.body === "sun" ? sunGlow : moonGlow, x - r * 5, y - r * 5, r * 10, r * 10);
          ctx.globalAlpha = a;
          ctx.fillStyle = b.body === "sun" ? "#fff6dc" : "#e6edf6";
          ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
          if (b.body === "moon") {
            ctx.fillStyle = "rgb(150 165 190 / 0.35)";
            ctx.beginPath(); ctx.arc(x - r * 0.3, y - r * 0.2, r * 0.25, 0, Math.PI * 2); ctx.arc(x + r * 0.35, y + r * 0.3, r * 0.18, 0, Math.PI * 2); ctx.fill();
          }
        }
        ctx.restore();
      }
      if (weather) {
        ctx.strokeStyle = "#d2e1e8";
        ctx.lineWidth = 1;
        for (const r of weather.ripples) {
          const s = rippleShape(r);
          ctx.globalAlpha = s.alpha;
          ctx.beginPath(); ctx.ellipse(r.x, r.y, s.rx, Math.max(0.5, s.ry), 0, 0, Math.PI * 2); ctx.stroke();
        }
        ctx.fillStyle = "#f4f8fb";
        for (const s of weather.settled) {
          const m = meltShape(s);
          ctx.globalAlpha = m.alpha;
          ctx.beginPath(); ctx.arc(s.x, s.y, m.r, 0, Math.PI * 2); ctx.fill();
        }
        ctx.strokeStyle = "#cfdde3";
        ctx.lineWidth = 1.1;
        for (const d of weather.drops) {
          const k = d.len / Math.hypot(d.vx, d.vy);
          ctx.globalAlpha = d.alpha;
          ctx.beginPath(); ctx.moveTo(d.x, d.y); ctx.lineTo(d.x - d.vx * k, d.y - d.vy * k); ctx.stroke();
        }
        for (const f of weather.flakes) {
          ctx.globalAlpha = f.alpha;
          ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2); ctx.fill();
        }
        ctx.fillStyle = "#dbe8ee";
        for (const b of weather.bits) {
          ctx.globalAlpha = Math.min(1, b.life / 0.15) * 0.7;
          ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2); ctx.fill();
        }
      }
      for (const d of dew) {
        ctx.globalAlpha = 0.7;
        ctx.fillStyle = "#e2eef2";
        ctx.beginPath(); ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 0.9;
        ctx.fillStyle = "#ffffff";
        ctx.beginPath(); ctx.arc(d.x - d.r * 0.35, d.y - d.r * 0.35, Math.max(0.4, d.r * 0.3), 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = "#f3d27a";
      for (const g of pollen) {
        ctx.globalAlpha = Math.min(1, g.life / 1.2) * 0.85;
        ctx.beginPath(); ctx.arc(g.x, g.y, g.r, 0, Math.PI * 2); ctx.fill();
      }
      for (const f of fireflies) {
        if (f.glow <= 0.02) continue;
        const s = 34 * (0.6 + 0.4 * f.glow);
        ctx.globalAlpha = f.glow;
        ctx.drawImage(firefly, f.x - s / 2, f.y - s / 2, s, s);
      }
      if (bee) drawBee(ctx, bee, Math.max(12, 0.014 * w), t);
      if (weather && weather.flash > 0) {
        ctx.globalAlpha = weather.flash;
        ctx.fillStyle = "#dfe8ff";
        ctx.fillRect(0, 0, w, h);
      }
      ctx.globalAlpha = 1;
    };

    const report = () => {
      const d = canvas.dataset;
      d.drops = String(weather?.drops.length ?? 0);
      d.hits = String(weather?.hits ?? 0);
      d.ripples = String(weather?.ripples.length ?? 0);
      d.flakes = String(weather?.flakes.length ?? 0);
      d.settled = String(weather?.settledTotal ?? 0);
      d.shakes = String(weather?.shakes ?? 0);
      d.fireflies = String(fireflies.length);
      d.pollen = String(pollen.length);
      d.bee = bee ? "1" : "0";
      d.dew = String(dew.length);
      d.arc = arc ? "1" : "0";
      d.map = map ? "1" : "0";
    };

    const frame = (now: number) => {
      raf = 0;
      if (!shown || !onScreen) { last = 0; return; }
      if (low && last && now - lastDraw < 31) { raf = requestAnimationFrame(frame); return; }
      const realDt = last ? Math.min((now - last) / 1000, 2) : 1 / 60;
      const dt = Math.min(realDt, 0.25);
      last = now;
      lastDraw = now;
      // Frames running long: drop to 30 a second with fewer drops.
      if (!low && dt > 0) {
        frames++;
        if (dt > 0.024) slowFrames++;
        if (frames >= 90) {
          if (slowFrames > 45) { low = true; scale = 0.5; }
          frames = slowFrames = 0;
        }
      }
      sync();
      update(dt, realDt);
      draw();
      if (now - lastReport > 250) { report(); lastReport = now; }
      if (busy()) raf = requestAnimationFrame(frame);
      else { report(); last = 0; }
    };
    const wakeUp = () => {
      if (!raf && shown && onScreen) raf = requestAnimationFrame(frame);
    };
    wake.current = wakeUp;

    const toLocal = (cx: number, cy: number): Pointer | null => {
      const x = cx - rect.left, y = cy - rect.top;
      return x >= 0 && y >= 0 && x <= rect.width && y <= rect.height ? { x: (x / rect.width) * w, y: (y / rect.height) * h } : null;
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" && !holding) return;
      const now = performance.now();
      const dtm = Math.max(1, now - lastMove.t) / 1000;
      const speed = Math.hypot(e.clientX - lastMove.x, e.clientY - lastMove.y) / dtm;
      const dx = e.clientX - lastMove.x;
      if (lastMove.t && dtm < 0.2) {
        pointerSpeed = Math.max(pointerSpeed * 0.8, speed);
        pointerVx += (dx / dtm - pointerVx) * 0.3;
      }
      lastMove = { x: e.clientX, y: e.clientY, t: now };
      pointer = toLocal(e.clientX, e.clientY);
      // Brushing past a label nudges it the way the pointer is going.
      for (const l of wobble) {
        const inside = !!l.r && e.clientX >= l.r.left && e.clientX <= l.r.right && e.clientY >= l.r.top && e.clientY <= l.r.bottom;
        if (inside && !l.inside) l.s = { x: l.s.x, v: l.s.v + (dx >= 0 ? 30 : -30) };
        l.inside = inside;
      }
      wakeUp();
    };
    const onDown = (e: PointerEvent) => {
      if (e.pointerType === "mouse") return;
      pointer = toLocal(e.clientX, e.clientY);
      holding = !!pointer;
      if (holding) wakeUp();
    };
    const onUp = (e: PointerEvent) => {
      if (e.pointerType === "mouse") return;
      holding = false;
      pointer = null;
    };
    const onScroll = () => {
      rect = canvas.getBoundingClientRect();
      for (const l of wobble) l.r = l.el.getBoundingClientRect();
      wakeUp();
    };
    const onVisible = () => { shown = !document.hidden; if (shown) wakeUp(); };

    const labels = labelsRef.current?.querySelectorAll<HTMLElement>(".callout") ?? [];
    labels.forEach((el) => wobble.push({ el, s: { x: 0, v: 0 }, inside: false, r: null }));

    size();
    const offTilt = subscribeTilt(() => wakeUp());
    const ro = new ResizeObserver(() => { size(); wakeUp(); });
    ro.observe(canvas);
    const io = new IntersectionObserver(([entry]) => { onScreen = !!entry?.isIntersecting; if (onScreen) wakeUp(); });
    io.observe(canvas);
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerdown", onDown, { passive: true });
    window.addEventListener("pointerup", onUp, { passive: true });
    window.addEventListener("pointercancel", onUp, { passive: true });
    window.addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("visibilitychange", onVisible);
    wakeUp();

    return () => {
      cancelAnimationFrame(raf);
      wake.current = () => {};
      offTilt();
      ro.disconnect();
      io.disconnect();
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      window.removeEventListener("scroll", onScroll);
      document.removeEventListener("visibilitychange", onVisible);
      depthEl?.style.removeProperty("--shake-x");
      depthEl?.style.removeProperty("--shake-y");
      for (const l of wobble) l.el.style.removeProperty("--wob");
    };
  }, [reduce, depthRef, labelsRef]);

  if (reduce) return null;
  const falling = !!fallOf(effect);
  return <canvas ref={canvasRef} aria-hidden="true" className={`hero-life absolute inset-0 h-full w-full ${falling ? "weather-fx" : ""}`} />;
}

/** A small bee: striped body facing where it flies, a dark head, two flickering wings. */
function drawBee(ctx: CanvasRenderingContext2D, bee: Bee, size: number, t: number) {
  const face = bee.vx >= 0 ? 1 : -1;
  const tilt = Math.max(-0.4, Math.min(0.4, bee.vy / 400));
  ctx.save();
  ctx.translate(bee.x, bee.y);
  ctx.scale(face, 1);
  ctx.rotate(tilt * face);
  const rx = size * 0.5, ry = size * 0.32;
  // Wings, flickering.
  const flap = 0.55 + 0.45 * Math.abs(Math.sin(t * 90));
  ctx.globalAlpha = 0.45;
  ctx.fillStyle = "#eef6ff";
  ctx.beginPath(); ctx.ellipse(-rx * 0.1, -ry * 1.1, rx * 0.55, ry * 0.9 * flap, -0.5, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(rx * 0.25, -ry * 1.05, rx * 0.45, ry * 0.75 * flap, 0.3, 0, Math.PI * 2); ctx.fill();
  // Body with stripes.
  ctx.globalAlpha = 1;
  ctx.save();
  ctx.beginPath(); ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2); ctx.clip();
  ctx.fillStyle = "#e3ad2e";
  ctx.fillRect(-rx, -ry, rx * 2, ry * 2);
  ctx.fillStyle = "#2b1d0c";
  for (const sx of [-0.55, -0.1, 0.35]) ctx.fillRect(rx * sx, -ry, rx * 0.22, ry * 2);
  ctx.restore();
  ctx.fillStyle = "#1e150a";
  ctx.beginPath(); ctx.arc(rx * 0.95, -ry * 0.05, ry * 0.62, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  ctx.globalAlpha = 1;
}
