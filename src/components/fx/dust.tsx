"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

/*
 * Dust in the light: a small physics simulation behind every page.
 *
 * Each mote has a position, a velocity and a depth. Every frame it feels a slow upward drift with a
 * little random jitter, drag, a push away from the pointer (a breath of wind) and the page's scroll
 * (nearer motes move more, which gives parallax; a fast scroll draws them as short streaks). Motes
 * glow warm where they cross the lamp's beam and fade to faint teal outside it. Drawn at most 30
 * times a second, paused in a hidden tab, one still frame with reduced motion (switched live), and
 * skipped on the call screens. Positions are drawn on a canvas, so the strict CSP is untouched.
 */

const FRAME_MS = 33;
const WIND_RADIUS = 150;

type Mote = { x: number; y: number; vx: number; vy: number; r: number; depth: number; phase: number };

/** Call screens: nothing animating behind a video call. */
export function isVideoRoom(pathname: string): boolean {
  return /^\/(call|admin\/calls)\//.test(pathname);
}

function startDust(canvas: HTMLCanvasElement): () => void {
  const context = canvas.getContext("2d");
  if (!context) return () => {};
  const ctx = context;
  const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  const count = finePointer ? 90 : 36;

  let width = 0;
  let height = 0;
  let still = motionQuery.matches;
  let frame = 0;
  let last = 0;
  let lastScroll = window.scrollY;
  let scrollVelocity = 0;
  const pointer = { x: -9999, y: -9999 };
  const motes: Mote[] = [];

  const spawn = (anywhere: boolean): Mote => ({
    x: Math.random() * width,
    y: anywhere ? Math.random() * height : height + 8,
    vx: (Math.random() - 0.5) * 6,
    vy: -(3 + Math.random() * 9),
    r: 0.6 + Math.random() * 1.5,
    depth: 0.35 + Math.random() * 0.85,
    phase: Math.random() * Math.PI * 2,
  });

  function size() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  /** How much of the lamp's beam a point sits in (0 to 1): a soft band from the upper left. */
  function beam(x: number, y: number): number {
    const ox = width * 0.16;
    const dx = 0.47;
    const dy = 0.88;
    const distance = Math.abs((x - ox) * dy - y * dx);
    const spread = Math.max(width, height) * 0.2;
    return Math.exp(-((distance / spread) ** 2));
  }

  function step(dt: number) {
    const scroll = window.scrollY;
    const scrolled = scroll - lastScroll;
    lastScroll = scroll;
    scrollVelocity += (scrolled / Math.max(dt, 0.001) - scrollVelocity) * 0.25;
    for (const m of motes) {
      // Drift up with a little jitter, against drag.
      m.vx += (Math.random() - 0.5) * 22 * dt;
      m.vy += (-7 * m.depth - m.vy) * 0.8 * dt + (Math.random() - 0.5) * 18 * dt;
      // A breath of wind away from the pointer.
      const px = m.x - pointer.x;
      const py = m.y - pointer.y;
      const d = Math.hypot(px, py);
      if (d < WIND_RADIUS && d > 0.5) {
        const push = (1 - d / WIND_RADIUS) * 700 * m.depth;
        m.vx += (px / d) * push * dt;
        m.vy += (py / d) * push * dt;
      }
      const drag = 1 - Math.min(1, 1.4 * dt);
      m.vx *= drag;
      m.vy *= drag;
      // Scrolling carries nearer motes further (parallax).
      m.x += m.vx * dt;
      m.y += m.vy * dt - scrolled * 0.35 * m.depth;
      if (m.y < -12) Object.assign(m, spawn(false));
      if (m.y > height + 12) Object.assign(m, spawn(false), { y: -8 });
      if (m.x < -12) m.x = width + 10;
      if (m.x > width + 12) m.x = -10;
    }
  }

  function draw(now: number) {
    ctx.clearRect(0, 0, width, height);
    const streak = Math.abs(scrollVelocity) > 280 ? Math.max(-90, Math.min(90, scrollVelocity * 0.035)) : 0;
    for (const m of motes) {
      const light = beam(m.x, m.y);
      const twinkle = 0.75 + 0.25 * Math.sin(now * 0.0012 + m.phase);
      const alpha = Math.min(0.9, (0.1 + 0.7 * light) * m.depth * twinkle);
      const warm = light > 0.3;
      const color = warm ? `255, 222, 160` : `180, 222, 210`;
      const radius = m.r * m.depth;
      if (streak && !still) {
        ctx.strokeStyle = `rgba(${color}, ${(alpha * 0.8).toFixed(3)})`;
        ctx.lineWidth = radius * 1.6;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(m.x, m.y);
        ctx.lineTo(m.x, m.y + streak * m.depth);
        ctx.stroke();
        continue;
      }
      if (warm && radius > 1) {
        ctx.fillStyle = `rgba(${color}, ${(alpha * 0.18).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(m.x, m.y, radius * 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = `rgba(${color}, ${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(m.x, m.y, radius, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function loop(now: number) {
    frame = requestAnimationFrame(loop);
    if (document.hidden || now - last < FRAME_MS) return;
    const dt = last ? Math.min(0.1, (now - last) / 1000) : FRAME_MS / 1000;
    last = now;
    step(dt);
    draw(now);
  }

  function restart() {
    cancelAnimationFrame(frame);
    frame = 0;
    last = 0;
    if (still) draw(0);
    else frame = requestAnimationFrame(loop);
  }

  const onResize = () => {
    size();
    if (still) draw(0);
  };
  const onPointer = (e: PointerEvent) => {
    pointer.x = e.clientX;
    pointer.y = e.clientY;
  };
  const onLeave = () => {
    pointer.x = -9999;
    pointer.y = -9999;
  };
  const onMotion = () => {
    still = motionQuery.matches;
    restart();
  };

  size();
  for (let i = 0; i < count; i++) motes.push(spawn(true));
  restart();
  window.addEventListener("resize", onResize);
  if (finePointer) {
    window.addEventListener("pointermove", onPointer, { passive: true });
    document.addEventListener("pointerleave", onLeave);
  }
  motionQuery.addEventListener("change", onMotion);
  return () => {
    cancelAnimationFrame(frame);
    window.removeEventListener("resize", onResize);
    window.removeEventListener("pointermove", onPointer);
    document.removeEventListener("pointerleave", onLeave);
    motionQuery.removeEventListener("change", onMotion);
  };
}

export function Dust() {
  const room = isVideoRoom(usePathname());
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (room || !canvas) return;
    return startDust(canvas);
  }, [room]);
  return room ? null : <canvas ref={ref} className="scene-dust" />;
}
