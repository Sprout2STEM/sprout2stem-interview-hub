"use client";

import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { bumpFloats, makeFloat, springEasing, stepFloat, type Float } from "@/lib/call/motion";
import { REACTION_GAP_MS, REACTION_NAMES, REACTIONS, type Reaction } from "@/lib/call/reactions";
import { motionOn } from "@/lib/sea/motion";

/**
 * What moves in a call: reactions floating up (and bumping into each other), and tiles springing to their
 * new places when someone joins or leaves, so you can follow who went where. None of the sliding with
 * reduced motion or motion paused. The living sea stays off during a call: the video needs the computer.
 */
const SPRING = springEasing();
/** Browsers without linear() easings get a plain ease. */
const tileEase = () => (window.CSS?.supports?.("transition-timing-function", "linear(0, 1)") ? { duration: 600, easing: SPRING } : { duration: 220, easing: "ease-out" });

export interface FloatItem { id: string; reaction: Reaction; name: string }

/** Reactions floating up from the bottom of the call: buoyant, swaying, fading (lib/call/motion.ts). */
export function ReactionLayer({ items, onDone }: { items: FloatItem[]; onDone: (id: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const state = useRef(new Map<string, Float>());
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  }, [onDone]);

  useEffect(() => {
    const layer = box.current;
    if (!layer || items.length === 0) return;
    const w = layer.clientWidth, h = layer.clientHeight;
    for (const item of items) {
      if (!state.current.has(item.id)) state.current.set(item.id, makeFloat(w * (0.08 + Math.random() * 0.22), h - 40));
    }
    let frame = 0, last = 0;
    const tick = (now: number) => {
      const dt = last ? (now - last) / 1000 : 1 / 60;
      last = now;
      bumpFloats([...state.current.values()], dt, w);
      for (const el of Array.from(layer.querySelectorAll<HTMLElement>("[data-float]"))) {
        const id = el.dataset.float!;
        const f = state.current.get(id);
        const p = f ? stepFloat(f, dt) : null;
        if (!p) {
          state.current.delete(id);
          done.current(id);
          continue;
        }
        el.style.setProperty("--rx", `${p.x.toFixed(1)}px`);
        el.style.setProperty("--ry", `${p.y.toFixed(1)}px`);
        el.style.setProperty("--ra", p.alpha.toFixed(3));
        el.style.setProperty("--rs", p.scale.toFixed(3));
      }
      frame = state.current.size ? requestAnimationFrame(tick) : 0;
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [items]);

  return (
    <div ref={box} className="reaction-layer" aria-hidden="true">
      {items.map((r) => (
        <span key={r.id} data-float={r.id} className="reaction-float">
          <span>{REACTIONS[r.reaction]}</span>
          <small>{r.name}</small>
        </span>
      ))}
    </div>
  );
}

/** The reactions button and its tray of emoji, in the call's controls. */
export function ReactionButton({ onReact }: { onReact: (r: Reaction) => void }) {
  const [open, setOpen] = useState(false);
  const lastSent = useRef(0);
  const area = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    const onDown = (e: PointerEvent) => { if (!area.current?.contains(e.target as Node)) setOpen(false); };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown);
    };
  }, [open]);
  return (
    <div ref={area} className="relative">
      <button type="button" aria-label="Reactions" title="Reactions" aria-expanded={open} onClick={() => setOpen((o) => !o)}
        className={`call-btn inline-flex size-12 shrink-0 items-center justify-center text-[1.35rem] ${open ? "call-btn-on" : ""}`}>
        <span aria-hidden="true">🍀</span>
      </button>
      {open && (
        <div role="group" aria-label="Pick a reaction" className="reaction-tray call-panel absolute bottom-[4.25rem] left-1/2 z-30 flex -translate-x-1/2 gap-1 p-1.5">
          {(Object.keys(REACTIONS) as Reaction[]).map((r) => (
            <button key={r} type="button" aria-label={REACTION_NAMES[r]} title={REACTION_NAMES[r]}
              onClick={() => {
                const now = Date.now();
                if (now - lastSent.current < REACTION_GAP_MS) return;
                lastSent.current = now;
                onReact(r);
              }}
              className="reaction-pick inline-flex size-11 items-center justify-center text-[1.5rem]">
              <span aria-hidden="true">{REACTIONS[r]}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Tiles slide (FLIP): when the layout changes (someone joins or leaves, a screen is shared),
 * each tile starts where it was and slides to its new place; a new tile grows in.
 */
export function useTileFlip(ref: RefObject<HTMLElement | null>, layoutKey: string) {
  const rects = useRef(new Map<string, DOMRect>());
  useLayoutEffect(() => {
    const grid = ref.current;
    if (!grid) return;
    const tiles = Array.from(grid.querySelectorAll<HTMLElement>("[data-tile]"));
    const next = new Map(tiles.map((el) => [el.dataset.tile!, el.getBoundingClientRect()] as const));
    const first = rects.current.size === 0;
    if (!first && motionOn()) {
      for (const el of tiles) {
        const before = rects.current.get(el.dataset.tile!);
        const after = next.get(el.dataset.tile!)!;
        const frames: Keyframe[] = before
          ? [{ transformOrigin: "0 0", transform: `translate(${before.left - after.left}px, ${before.top - after.top}px) scale(${before.width / after.width}, ${before.height / after.height})` }, { transformOrigin: "0 0", transform: "none" }]
          : [{ opacity: 0, transform: "scale(0.92)" }, { opacity: 1, transform: "none" }];
        if (before && Math.abs(before.left - after.left) < 1 && Math.abs(before.top - after.top) < 1 && Math.abs(before.width - after.width) < 1) continue;
        el.animate(frames, tileEase());
        grid.dataset.moved = String(Number(grid.dataset.moved ?? 0) + 1);
      }
    }
    rects.current = next;
  }, [ref, layoutKey]);
  // Keep the "before" picture current when the window changes size.
  useEffect(() => {
    const grid = ref.current;
    if (!grid) return;
    const ro = new ResizeObserver(() => {
      rects.current = new Map(Array.from(grid.querySelectorAll<HTMLElement>("[data-tile]")).map((el) => [el.dataset.tile!, el.getBoundingClientRect()] as const));
    });
    ro.observe(grid);
    return () => ro.disconnect();
  }, [ref]);
}
