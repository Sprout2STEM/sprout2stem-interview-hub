"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * A hand-drawn green underline, like ink in a field journal. It draws itself the first time the
 * heading comes into view; with reduced motion (or without IntersectionObserver) it's simply drawn.
 */
export function Ink({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || !("IntersectionObserver" in window)) {
      el.dataset.drawn = "true";
      return;
    }
    const seen = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        el.dataset.drawn = "true";
        seen.disconnect();
      }
    }, { threshold: 0.6 });
    seen.observe(el);
    return () => seen.disconnect();
  }, []);
  return (
    <span ref={ref} className="ink">
      {children}
      <svg className="ink-line" viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true" focusable="false">
        <path pathLength={1} d="M1 6.5C18 3.5 34 8 52 5.2S84 4.4 99 6" />
      </svg>
    </span>
  );
}
