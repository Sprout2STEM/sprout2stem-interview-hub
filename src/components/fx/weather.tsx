"use client";

import { useSyncExternalStore } from "react";

/**
 * Shared by the hero: whether the visitor asked for reduced motion (switched live), and the fog
 * layer that drifts over the render in fog (still with reduced motion). The rain, snow and the rest
 * of the hero's motion are drawn by hero-life.tsx.
 */
const reduceQuery = "(prefers-reduced-motion: reduce)";
const onReduce = (cb: () => void) => {
  const m = window.matchMedia(reduceQuery);
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
};
export const useReducedMotion = () => useSyncExternalStore(onReduce, () => window.matchMedia(reduceQuery).matches, () => false);

export function SkyFog() {
  return <div aria-hidden="true" className="sky-fog absolute inset-0" />;
}
