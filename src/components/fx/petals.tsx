"use client";

import { useEffect, useRef } from "react";
import { spawnClover, spawnPetals, stepPetals, type Petal } from "@/lib/petals";

const LIFE = 3.6; // seconds before the petals fade
const FADE = 0.7;
const AMBER = ["#f0b64a", "#f6cf7c", "#ffe6a8"];
const LEAF = "#6cc287";

const CLOVER = ["#4f9e62", "#6cc287"];

function drawPetal(ctx: CanvasRenderingContext2D, p: Petal) {
  const s = p.size;
  if (p.tone === -2) {
    // A clover leaf: three round lobes and a short stalk, tumbling edge-on and back.
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.angle);
    ctx.scale(1, 0.2 + 0.8 * Math.abs(Math.cos(p.flip)));
    ctx.fillStyle = CLOVER[Math.floor(p.phase) % 2]!;
    for (const a of [-90, 30, 150]) {
      const r = (a * Math.PI) / 180;
      ctx.beginPath();
      ctx.arc(Math.cos(r) * s * 0.5, Math.sin(r) * s * 0.5, s * 0.52, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = "#3d7f4d";
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, s * 1.2); ctx.stroke();
    ctx.restore();
    return;
  }
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(p.angle);
  ctx.scale(1, 0.25 + 0.75 * Math.abs(Math.cos(p.flip))); // tumbling: the petal turns edge-on and back
  ctx.beginPath();
  ctx.moveTo(0, -s);
  ctx.bezierCurveTo(s * 0.9, -s * 0.5, s * 0.6, s * 0.8, 0, s);
  ctx.bezierCurveTo(-s * 0.6, s * 0.8, -s * 0.9, -s * 0.5, 0, -s);
  ctx.fillStyle = p.tone < 0 ? LEAF : AMBER[p.tone]!;
  ctx.fill();
  ctx.restore();
}

/**
 * A burst of amber petals (and a few leaves) thrown up from where this sits, falling back with
 * gravity, air drag and a sway, bouncing on the bottom of the window and fading after a few
 * seconds (lib/petals.ts has the physics). Plays once when it mounts: after booking, and after a
 * decision is sent. Drawn on its own canvas over the page (added to <body>, so no card clips it,
 * and styled by class for the content security policy). Nothing at all with reduced motion.
 */
export function Petals({ count = 44, clover = 0 }: { count?: number; clover?: number }) {
  const anchor = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const at = anchor.current;
    if (!at || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    canvas.className = "petals";
    canvas.setAttribute("aria-hidden", "true");
    document.body.append(canvas);

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const size = () => {
      canvas.width = Math.round(window.innerWidth * dpr);
      canvas.height = Math.round(window.innerHeight * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    size();
    const box = at.getBoundingClientRect();
    const origin = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    const petals = [...spawnPetals(count, origin), ...spawnClover(clover, origin)];
    canvas.dataset.clover = String(clover);
    const start = performance.now();
    let last = start;
    let frame = 0;

    const draw = (now: number) => {
      // Physics steps by the frame; the petals' life runs on the clock, so a slow device still clears them on time.
      const dt = (now - last) / 1000;
      const t = (now - start) / 1000;
      last = now;
      stepPetals(petals, dt, window.innerHeight - 6, t);
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      ctx.globalAlpha = t > LIFE ? Math.max(0, 1 - (t - LIFE) / FADE) : 1;
      for (const p of petals) drawPetal(ctx, p);
      if (t < LIFE + FADE) frame = requestAnimationFrame(draw);
      else canvas.remove();
    };
    frame = requestAnimationFrame(draw);
    window.addEventListener("resize", size);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", size);
      canvas.remove();
    };
  }, [count, clover]);

  return <span ref={anchor} aria-hidden="true" className="petal-anchor" />;
}
