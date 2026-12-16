"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import type { Effect } from "@/lib/sky/rules";

/**
 * The live part of the hero's weather, over the Blender render: falling rain (drizzle, rain, a
 * storm with an occasional soft flash of lightning) or snow on a canvas, or a drifting fog layer.
 * 30 frames a second at most, paused off-screen and in hidden tabs; nothing falls with reduced
 * motion (fog stays as a still layer). Lightning never strobes: one gentle flash every 8 to 15 s.
 */
const reduceQuery = "(prefers-reduced-motion: reduce)";
const onReduce = (cb: () => void) => {
  const m = window.matchMedia(reduceQuery);
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
};
export const useReducedMotion = () => useSyncExternalStore(onReduce, () => window.matchMedia(reduceQuery).matches, () => false);

interface Drop { x: number; y: number; v: number; len: number; a: number; r: number; phase: number }

export function WeatherFx({ effect }: { effect: Effect }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const reduce = useReducedMotion();
  const falling = effect === "rain" || effect === "drizzle" || effect === "storm" || effect === "snow";

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !falling || reduce) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    let w = 0, h = 0;
    const size = () => {
      w = canvas.clientWidth; h = canvas.clientHeight;
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    size();
    const snow = effect === "snow";
    const per = { drizzle: 110, rain: 260, storm: 380, snow: 170 }[effect as "drizzle" | "rain" | "storm" | "snow"];
    const count = Math.round(per * Math.max(0.35, w / 1440));
    const wind = effect === "storm" ? -260 : snow ? -20 : -110;
    const spawn = (top: boolean): Drop => ({
      x: Math.random() * (w + 200), y: top ? -Math.random() * 60 : Math.random() * h,
      v: snow ? 40 + Math.random() * 55 : effect === "drizzle" ? 520 + Math.random() * 220 : 900 + Math.random() * 450,
      len: effect === "drizzle" ? 7 + Math.random() * 6 : 14 + Math.random() * 16,
      a: snow ? 0.55 + Math.random() * 0.4 : 0.18 + Math.random() * 0.28,
      r: 1 + Math.random() * 2.4, phase: Math.random() * Math.PI * 2,
    });
    const drops = Array.from({ length: count }, () => spawn(false));
    let flash = 0;
    let nextFlash = 8 + Math.random() * 7;
    let last = performance.now(), t = 0, frame = 0, shown = true, visible = true;

    const draw = (now: number) => {
      frame = requestAnimationFrame(draw);
      if (!shown || !visible || now - last < 33) return;
      const dt = Math.min((now - last) / 1000, 0.1);
      last = now; t += dt;
      ctx.clearRect(0, 0, w, h);
      if (snow) {
        ctx.fillStyle = "#f4f8fb";
        for (const d of drops) {
          d.y += d.v * dt; d.x += (Math.sin(t * 1.3 + d.phase) * 22 + wind) * dt;
          if (d.y > h + 4 || d.x < -10) Object.assign(d, spawn(true));
          ctx.globalAlpha = d.a; ctx.beginPath(); ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2); ctx.fill();
        }
      } else {
        ctx.strokeStyle = "#cfdde3"; ctx.lineWidth = 1.1;
        const slant = wind / 1000;
        for (const d of drops) {
          d.y += d.v * dt; d.x += wind * dt;
          if (d.y > h + d.len || d.x < -20) Object.assign(d, spawn(true));
          ctx.globalAlpha = d.a; ctx.beginPath(); ctx.moveTo(d.x, d.y); ctx.lineTo(d.x - slant * d.len, d.y - d.len); ctx.stroke();
        }
        if (effect === "storm") {
          nextFlash -= dt;
          if (nextFlash <= 0) { flash = 0.3; nextFlash = 8 + Math.random() * 7; }
          if (flash > 0) {
            ctx.globalAlpha = flash; ctx.fillStyle = "#dfe8ff"; ctx.fillRect(0, 0, w, h);
            flash = Math.max(0, flash - dt * 0.9);
          }
        }
      }
      ctx.globalAlpha = 1;
    };
    frame = requestAnimationFrame(draw);
    const io = new IntersectionObserver(([e]) => { visible = !!e?.isIntersecting; });
    io.observe(canvas);
    const onVis = () => { shown = !document.hidden; last = performance.now(); };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("resize", size);
    return () => {
      cancelAnimationFrame(frame); io.disconnect();
      document.removeEventListener("visibilitychange", onVis); window.removeEventListener("resize", size);
    };
  }, [effect, falling, reduce]);

  return (
    <>
      {effect === "fog" && <div aria-hidden="true" className="sky-fog absolute inset-0" />}
      {falling && !reduce && <canvas ref={ref} aria-hidden="true" className="weather-fx absolute inset-0 h-full w-full" />}
    </>
  );
}
