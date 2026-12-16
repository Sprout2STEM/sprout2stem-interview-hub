"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";
import { Art, ART_WIDTHS } from "./art";

/**
 * The clover flower opens when you hover over it (tap on a touch screen). The 4K hero renders show
 * the head in full bloom; over it lie four small renders of the same patch (art/blender/clover.py
 * with --crop flower: 609 × 521 px at 2826, 498 of the 3840 × 2160 frame, `.bloom-at` in
 * globals.css) with the head as a bud and opening (--open 0, 0.33, 0.5, 0.67). The bud is on top;
 * blooming fades the frames out one by one down to the full render, closing fades them back in.
 * Each patch is rendered from the same scene, so it matches the full render to the pixel; a soft
 * edge hides the rest. With reduced motion it simply switches.
 */
const FRAMES = [3, 2, 1, 0]; // painted bottom to top, so the bud (0) lies on top
export const FULL = FRAMES.length;

export function useBloom(reduce: boolean) {
  const [level, setLevel] = useState(0); // 0 = bud … 4 = full bloom
  const [target, setTarget] = useState(0);
  const closing = useRef<ReturnType<typeof setTimeout>>(undefined);

  // Step toward the target one frame at a time: quickly open, slowly close.
  useEffect(() => {
    if (level === target) return;
    const id = setTimeout(() => setLevel((l) => (reduce ? target : l + Math.sign(target - l))), reduce ? 0 : target > level ? 150 : 260);
    return () => clearTimeout(id);
  }, [level, target, reduce]);
  useEffect(() => () => clearTimeout(closing.current), []);

  const bloom = () => { clearTimeout(closing.current); setTarget(FULL); };
  const later = () => { clearTimeout(closing.current); closing.current = setTimeout(() => setTarget(0), 1200); };
  const hit = {
    onPointerEnter: (e: PointerEvent) => { if (e.pointerType === "mouse") bloom(); },
    onPointerLeave: (e: PointerEvent) => { if (e.pointerType === "mouse") later(); },
    onPointerDown: (e: PointerEvent) => {
      if (e.pointerType === "mouse") return;
      clearTimeout(closing.current);
      setTarget((t) => (t ? 0 : FULL));
    },
  };
  return { level, hit };
}

/** The opening frames for one sky, laid over its render (inside `.sky-stage`). */
export function BloomFrames({ scene, level }: { scene: string; level: number }) {
  const name = scene.replace(/^sky-/, "bloom-");
  return (
    <>
      {FRAMES.map((k) => (
        <Art key={k} name={`${name}-${k}`} widths={ART_WIDTHS.bloom} width={609} height={521} priority={k === 0}
          sizes="(min-width: 64rem) 17vw, 22vw" className={`bloom-frame bloom-at absolute ${k < level ? "bloom-gone" : ""}`}
          imgClassName="block h-full w-full" />
      ))}
      <div aria-hidden="true" data-level={level} className="bloom-glow bloom-at absolute" />
    </>
  );
}
