"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

/*
 * The Sprout2STEM website's effects (sprout2stem.onrender.com), as the member portal has them:
 *
 * 1. A 3D grid world behind the page: a perspective floor and ceiling, slowly turning wireframe
 *    boxes, and stars that streak when you scroll. Scrolling walks you forward and the pointer
 *    tilts the camera. Drawn at most 30 times a second, paused in a hidden tab, and one still
 *    frame for anyone who asks for reduced motion (also when they switch it on mid-visit).
 * 2. A thin green-to-lime bar along the top that shows how far down the page is.
 * 3. The spotlight on cards (.spot in globals.css): a soft glow that follows the pointer.
 *
 * All of it is decoration: aria-hidden, never focusable, hidden in print. The call screens skip
 * the world, so a video call never competes with the animation for the computer's time.
 * Positions are set through the CSS object model, which the Content Security Policy allows.
 */

const WORLD_DEPTH = 4200;
const FRAME_MS = 32;

type Star = { x: number; y: number; z: number; h: number };
type Box = { x: number; y: number; z: number; w: number; h: number; t: number; s: number; hue: number };

const BACKGROUND = "#04130b";
const FLOOR = "rgba(143, 240, 180, 0.20)";
const CEILING = "rgba(143, 240, 180, 0.09)";
const nebula = (hue: number): [string, string] => [`hsla(${hue}, 90%, 45%, 0.20)`, `hsla(${hue - 70}, 95%, 50%, 0.07)`];
const boxInk = (hue: number, alpha: number) => `hsla(${hue}, 90%, 68%, ${alpha.toFixed(3)})`;
const starInk = (kind: number, alpha: number) =>
  kind > 0.82
    ? `rgba(200, 245, 66, ${(alpha * 0.9).toFixed(2)})`
    : kind > 0.6
      ? `rgba(143, 240, 180, ${(alpha * 0.9).toFixed(2)})`
      : `rgba(255, 255, 255, ${(alpha * 0.8).toFixed(2)})`;

/** The 12 edges of a box, as pairs of its 8 corners. */
const EDGES: [number, number][] = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];

const random = (min: number, max: number) => min + Math.random() * (max - min);
const clamp = (value: number, min: number, max: number) => (value < min ? min : value > max ? max : value);

/** Call screens: no animated world behind a call. */
export function isVideoRoom(pathname: string): boolean {
  return /^\/(call|admin\/calls)\//.test(pathname);
}

function startWorld(canvas: HTMLCanvasElement): () => void {
  const context = canvas.getContext("2d");
  if (!context) return () => {};
  const ctx = context;
  const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

  const stars: Star[] = [];
  const boxes: Box[] = [];
  for (let i = 0; i < (finePointer ? 200 : 90); i++) {
    stars.push({ x: random(-2200, 2200), y: random(-1200, 1200), z: random(0, WORLD_DEPTH), h: Math.random() });
  }
  for (let i = 0; i < 16; i++) {
    boxes.push({
      x: (i % 2 ? 1 : -1) * random(420, 1000),
      y: random(-240, 160),
      z: (i / 16) * WORLD_DEPTH + random(0, 120),
      w: random(140, 300),
      h: random(200, 560),
      t: random(0, 6.28),
      s: random(0.1, 0.35),
      hue: i % 3 === 0 ? 78 : 140 + (i % 5) * 5,
    });
  }

  let still = motionQuery.matches;
  let width = 0;
  let height = 0;
  let camX = 0;
  let camY = 0;
  let yaw = 0;
  let smoothScroll = window.scrollY;
  let previousZ = smoothScroll * 1.7;
  let lastDraw = 0;
  let frame = 0;
  const pointer = { nx: 0, ny: 0 };

  function size() {
    width = canvas.width = window.innerWidth;
    height = canvas.height = window.innerHeight;
  }

  function draw(now: number) {
    const scroll = still ? 0 : window.scrollY;
    smoothScroll += (scroll - smoothScroll) * (still ? 1 : 0.085);
    const camZ = smoothScroll * 1.7 + (still ? 0 : now * 0.012);
    const velocity = still ? 0 : camZ - previousZ;
    previousZ = camZ;
    const cx = width / 2;
    const cy = height * 0.46;
    const focal = height * 0.95;
    const ease = still ? 1 : 0.05;
    camX += (Math.sin(camZ * 0.0011) * 170 + pointer.nx * 120 - camX) * ease;
    camY += (pointer.ny * 70 - camY) * ease;
    yaw += (Math.cos(camZ * 0.0011) * 0.07 + pointer.nx * 0.06 - yaw) * ease;
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    const project = (wx: number, wy: number, depth: number): [number, number] | null => {
      const rx = wx * cos - depth * sin;
      const rz = wx * sin + depth * cos;
      if (rz < 30) return null;
      return [cx + (rx * focal) / rz, cy + ((wy - camY) * focal) / rz];
    };

    ctx.fillStyle = BACKGROUND;
    ctx.fillRect(0, 0, width, height);

    // A soft color glow that drifts with the scroll.
    const [inner, outer] = nebula(150 + Math.sin(camZ * 0.0005) * 14);
    const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(width, height) * 0.7);
    glow.addColorStop(0, inner);
    glow.addColorStop(0.5, outer);
    glow.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, width, height);

    // Grid floor and ceiling.
    ctx.lineWidth = 1;
    for (let side = -1; side <= 1; side += 2) {
      const gy = 300 * side;
      ctx.strokeStyle = side > 0 ? FLOOR : CEILING;
      ctx.beginPath();
      for (let k = -14; k <= 14; k++) {
        const a = project(k * 240 - camX, gy, 60);
        const b = project(k * 240 - camX, gy, 3400);
        if (a && b) {
          ctx.moveTo(a[0], a[1]);
          ctx.lineTo(b[0], b[1]);
        }
      }
      const offset = camZ % 240;
      for (let k = 0; k < 16; k++) {
        const depth = k * 240 - offset + 120;
        if (depth < 60) continue;
        const a = project(-3400 - camX, gy, depth);
        const b = project(3400 - camX, gy, depth);
        if (a && b) {
          ctx.moveTo(a[0], a[1]);
          ctx.lineTo(b[0], b[1]);
        }
      }
      ctx.stroke();
    }

    // Haze along the horizon.
    const fog = ctx.createLinearGradient(0, cy - height * 0.12, 0, cy + height * 0.34);
    fog.addColorStop(0, "rgba(4, 19, 11, 0.9)");
    fog.addColorStop(1, "rgba(4, 19, 11, 0)");
    ctx.fillStyle = fog;
    ctx.fillRect(0, cy - height * 0.12, width, height * 0.46);

    // Slowly turning wireframe boxes.
    for (const box of boxes) {
      const depth = (((box.z - camZ) % WORLD_DEPTH) + WORLD_DEPTH) % WORLD_DEPTH;
      if (depth < 80) continue;
      const alpha = Math.pow(clamp(1 - depth / WORLD_DEPTH, 0, 1), 1.3) * 0.8;
      if (alpha < 0.02) continue;
      const angle = box.t + (still ? 0 : now * 0.0002 * box.s * 10);
      const ca = Math.cos(angle);
      const sa = Math.sin(angle);
      const hw = box.w / 2;
      const hh = box.h / 2;
      const corners: ([number, number] | null)[] = [];
      for (let q = 0; q < 8; q++) {
        const lx = q & 1 ? hw : -hw;
        const lz = q & 2 ? hw : -hw;
        const ly = q & 4 ? hh : -hh;
        corners.push(project(box.x - camX + lx * ca - lz * sa, box.y + ly, depth + lx * sa + lz * ca));
      }
      ctx.strokeStyle = boxInk(box.hue, alpha);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (const [i, j] of EDGES) {
        const a = corners[i];
        const b = corners[j];
        if (a && b) {
          ctx.moveTo(a[0], a[1]);
          ctx.lineTo(b[0], b[1]);
        }
      }
      ctx.stroke();
    }

    // Stars, with streaks while you scroll.
    ctx.lineCap = "round";
    for (const star of stars) {
      const depth = (((star.z - camZ) % WORLD_DEPTH) + WORLD_DEPTH) % WORLD_DEPTH;
      if (depth < 50) continue;
      const point = project(star.x - camX, star.y, depth);
      if (!point || point[0] < 0 || point[0] > width || point[1] < 0 || point[1] > height) continue;
      const alpha = clamp(1 - depth / WORLD_DEPTH, 0, 1);
      const dot = 0.4 + alpha * 1.8;
      ctx.fillStyle = starInk(star.h, alpha);
      if (Math.abs(velocity) > 3) {
        const tail = project(star.x - camX, star.y, depth + clamp(velocity, -90, 90) * 3);
        if (tail) {
          ctx.strokeStyle = ctx.fillStyle;
          ctx.lineWidth = dot;
          ctx.beginPath();
          ctx.moveTo(point[0], point[1]);
          ctx.lineTo(tail[0], tail[1]);
          ctx.stroke();
          continue;
        }
      }
      ctx.fillRect(point[0], point[1], dot, dot);
    }
  }

  function loop(now: number) {
    frame = requestAnimationFrame(loop);
    if (document.hidden || now - lastDraw < FRAME_MS) return;
    lastDraw = now;
    draw(now);
  }

  function restart() {
    cancelAnimationFrame(frame);
    frame = 0;
    if (still) draw(0);
    else frame = requestAnimationFrame(loop);
  }

  function onResize() {
    size();
    if (still) draw(0);
  }
  function onPointer(event: PointerEvent) {
    pointer.nx = event.clientX / window.innerWidth - 0.5;
    pointer.ny = event.clientY / window.innerHeight - 0.5;
  }
  // Reduced motion, honoured live in both directions: on, the world settles on one still frame;
  // off again, it picks up moving.
  function onMotion() {
    still = motionQuery.matches;
    restart();
  }

  size();
  restart();
  window.addEventListener("resize", onResize);
  if (finePointer) window.addEventListener("pointermove", onPointer, { passive: true });
  motionQuery.addEventListener("change", onMotion);

  return () => {
    cancelAnimationFrame(frame);
    window.removeEventListener("resize", onResize);
    window.removeEventListener("pointermove", onPointer);
    motionQuery.removeEventListener("change", onMotion);
  };
}

/** The scroll bar along the top of the window. */
function startProgress(bar: HTMLDivElement): () => void {
  let frame = 0;
  const update = () => {
    frame = 0;
    const max = document.documentElement.scrollHeight - window.innerHeight;
    bar.style.setProperty("transform", `scaleX(${max > 4 ? clamp(window.scrollY / max, 0, 1) : 0})`);
  };
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(update);
  };
  update();
  window.addEventListener("scroll", schedule, { passive: true });
  window.addEventListener("resize", schedule);
  // Pages grow and shrink as content loads; check again when they do.
  const resize = new ResizeObserver(schedule);
  resize.observe(document.body);
  return () => {
    cancelAnimationFrame(frame);
    window.removeEventListener("scroll", schedule);
    window.removeEventListener("resize", schedule);
    resize.disconnect();
  };
}

/** Moves the spotlight of the card under a mouse or pen (.spot in globals.css). */
function startSpotlight(): () => void {
  let frame = 0;
  let card: HTMLElement | null = null;
  let x = 0;
  let y = 0;
  const update = () => {
    frame = 0;
    if (!card) return;
    const box = card.getBoundingClientRect();
    card.style.setProperty("--mx", `${Math.round(x - box.left)}px`);
    card.style.setProperty("--my", `${Math.round(y - box.top)}px`);
  };
  const onMove = (event: PointerEvent) => {
    if (event.pointerType === "touch") return;
    card = event.target instanceof Element ? event.target.closest<HTMLElement>(".spot") : null;
    x = event.clientX;
    y = event.clientY;
    if (card && !frame) frame = requestAnimationFrame(update);
  };
  document.addEventListener("pointermove", onMove, { passive: true });
  return () => {
    cancelAnimationFrame(frame);
    document.removeEventListener("pointermove", onMove);
  };
}

export function BrandEffects() {
  const room = isVideoRoom(usePathname());
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const progressRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (room || !canvas) return;
    return startWorld(canvas);
  }, [room]);

  useEffect(() => {
    const bar = progressRef.current;
    if (!bar) return;
    return startProgress(bar);
  }, []);

  useEffect(() => startSpotlight(), []);

  return (
    <>
      {!room && (
        <>
          <canvas ref={canvasRef} className="fx-canvas" aria-hidden="true" />
          <div className="fx-vignette" aria-hidden="true" />
        </>
      )}
      <div ref={progressRef} className="fx-progress" aria-hidden="true" />
    </>
  );
}
