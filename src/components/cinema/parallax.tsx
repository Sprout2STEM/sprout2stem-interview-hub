"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { settled, stepSpring, type SpringState } from "@/lib/spring";
import { autoTilt, subscribeTilt } from "@/lib/tilt";

/**
 * The camera for a shot: sets --px and --py (the pointer, -1 to 1, smoothed on a spring) and --sy
 * (the scroll, in pixels) on its element, so layers inside (.depth-far, .depth-mid, .depth-near in
 * globals.css) drift by depth. The skill: "the camera always moves, slowly; movement with parallax
 * is what separates a shot from a slideshow." Off with reduced motion; pointer drift only for mice.
 */
export function Parallax({ children, className }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    const fine = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
    let x: SpringState = { x: 0, v: 0 };
    let y: SpringState = { x: 0, v: 0 };
    let target = { x: 0, y: 0 };
    let frame = 0;
    let last = 0;

    const tick = (now: number) => {
      const dt = last ? (now - last) / 1000 : 1 / 60;
      last = now;
      x = stepSpring(x, target.x, dt);
      y = stepSpring(y, target.y, dt);
      el.style.setProperty("--px", x.x.toFixed(4));
      el.style.setProperty("--py", y.x.toFixed(4));
      frame = settled(x, target.x, 0.002) && settled(y, target.y, 0.002) ? 0 : requestAnimationFrame(tick);
    };
    const wake = () => {
      if (!frame) {
        last = 0;
        frame = requestAnimationFrame(tick);
      }
    };
    const onPointer = (e: PointerEvent) => {
      if (reduce.matches) return;
      target = { x: (e.clientX / window.innerWidth) * 2 - 1, y: (e.clientY / window.innerHeight) * 2 - 1 };
      wake();
    };
    let scrollFrame = 0;
    const onScroll = () => {
      if (scrollFrame) return;
      scrollFrame = requestAnimationFrame(() => {
        scrollFrame = 0;
        el.style.setProperty("--sy", reduce.matches ? "0" : String(Math.round(window.scrollY)));
      });
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    if (fine) window.addEventListener("pointermove", onPointer, { passive: true });
    // On phones, tilting moves the layers instead (src/lib/tilt.ts).
    const offTilt = subscribeTilt((t) => {
      if (reduce.matches) return;
      target = { x: t.x, y: t.y };
      wake();
    });
    const stopAuto = autoTilt();
    return () => {
      cancelAnimationFrame(frame);
      cancelAnimationFrame(scrollFrame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("pointermove", onPointer);
      offTilt();
      stopAuto();
    };
  }, []);
  return <div ref={ref} className={className}>{children}</div>;
}
