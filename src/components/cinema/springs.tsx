"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { settled, stepSpring, type SpringState } from "@/lib/spring";

/** Runs two springs toward a moving target and hands their values to `apply` each frame until they settle. */
function useSpringPair(apply: (a: number, b: number) => void) {
  const state = useRef({ a: { x: 0, v: 0 } as SpringState, b: { x: 0, v: 0 } as SpringState, ta: 0, tb: 0, frame: 0, last: 0 });
  useEffect(() => () => cancelAnimationFrame(state.current.frame), []);
  return (ta: number, tb: number) => {
    const s = state.current;
    s.ta = ta;
    s.tb = tb;
    if (s.frame) return;
    s.last = 0;
    const tick = (now: number) => {
      const dt = s.last ? (now - s.last) / 1000 : 1 / 60;
      s.last = now;
      s.a = stepSpring(s.a, s.ta, dt);
      s.b = stepSpring(s.b, s.tb, dt);
      apply(s.a.x, s.b.x);
      s.frame = settled(s.a, s.ta, 0.001) && settled(s.b, s.tb, 0.001) ? 0 : requestAnimationFrame(tick);
    };
    s.frame = requestAnimationFrame(tick);
  };
}

const motionOff = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches || !window.matchMedia("(hover: hover) and (pointer: fine)").matches;

/**
 * A card that tilts toward the pointer on springs and wobbles back into place when it leaves.
 * Mouse and pen only, and never with reduced motion.
 */
export function Tilt({ children, className = "" }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const move = useSpringPair((rx, ry) => {
    ref.current?.style.setProperty("transform", `perspective(900px) rotateX(${rx.toFixed(3)}deg) rotateY(${ry.toFixed(3)}deg)`);
  });
  return (
    <div
      ref={ref}
      className={`tilt ${className}`}
      onPointerMove={(e) => {
        if (motionOff() || e.pointerType === "touch") return;
        const r = e.currentTarget.getBoundingClientRect();
        const nx = (e.clientX - r.left) / r.width - 0.5;
        const ny = (e.clientY - r.top) / r.height - 0.5;
        move(-ny * 9, nx * 11);
      }}
      onPointerLeave={() => move(0, 0)}
    >
      {children}
    </div>
  );
}

/** The main button leans toward a nearby pointer on a spring, and settles back when it moves away. */
export function Magnetic({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null);
  const move = useSpringPair((x, y) => {
    ref.current?.style.setProperty("transform", `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0)`);
  });
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const el = ref.current;
      if (!el || motionOff()) return;
      const r = el.getBoundingClientRect();
      const near = e.clientX > r.left - 90 && e.clientX < r.right + 90 && e.clientY > r.top - 90 && e.clientY < r.bottom + 90;
      if (!near) return move(0, 0);
      const clamp = (v: number) => Math.max(-12, Math.min(12, v));
      move(clamp((e.clientX - (r.left + r.width / 2)) * 0.18), clamp((e.clientY - (r.top + r.height / 2)) * 0.18));
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => window.removeEventListener("pointermove", onMove);
  }, [move]);
  return <span ref={ref} className="magnetic">{children}</span>;
}
