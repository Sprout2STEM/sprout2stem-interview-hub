"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { settled, stepSpringWith, type SpringState } from "@/lib/spring";

/**
 * The applicant's progress plants lean as the page scrolls and spring back upright (physics part 3,
 * #30): each `.progress-plant` inside has its own loose spring, a little different from its
 * neighbours, toward an angle set by the scroll's speed (±8°). Nothing with reduced motion.
 */
export function ScrollSway({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    const plants = Array.from(root.querySelectorAll<SVGElement>(".progress-plant"));
    const springs: SpringState[] = plants.map(() => ({ x: 0, v: 0 }));
    let frame = 0, last = 0, lastY = window.scrollY, speed = 0;
    const tick = (now: number) => {
      const dt = last ? Math.min((now - last) / 1000, 0.25) : 1 / 60;
      last = now;
      const y = window.scrollY;
      speed += ((y - lastY) / Math.max(dt, 0.001) - speed) * 0.3;
      if (y === lastY) speed *= Math.exp(-dt / 0.12);
      lastY = y;
      const lean = Math.max(-8, Math.min(8, -speed * 0.008));
      let most = 0;
      plants.forEach((p, i) => {
        springs[i] = stepSpringWith(springs[i]!, lean, dt, 80 + i * 18, 0.3);
        p.style.setProperty("rotate", `${springs[i]!.x.toFixed(2)}deg`);
        most = Math.max(most, Math.abs(springs[i]!.x));
      });
      root.dataset.sway = most.toFixed(2);
      const still = Math.abs(speed) < 2 && springs.every((s) => settled(s, 0, 0.02));
      frame = still ? 0 : requestAnimationFrame(tick);
      if (!frame) last = 0;
    };
    const wake = () => {
      if (!frame && !reduce.matches) frame = requestAnimationFrame(tick);
    };
    window.addEventListener("scroll", wake, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", wake);
    };
  }, []);
  return <div ref={ref}>{children}</div>;
}
