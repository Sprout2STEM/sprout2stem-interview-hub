"use client";

import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { makeFloat, stepFloat, type Float } from "@/lib/physics/motion";
import { REACTION_GAP_MS, REACTION_NAMES, REACTIONS, type Reaction } from "@/lib/call/reactions";

/**
 * The calls' small physics (part 4): floating reactions (#37), the tiles springing to their new
 * places when someone joins or leaves (#39). Chat messages rising (#36), the knock (#38) and the
 * speaking ring (#40) live in meet-call.tsx, parts.tsx and globals.css. None of it with reduced motion.
 */
const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
// The same spring as the page slides (motion.ts springEasing(170, 0.62)), for tiles moving home.
const SPRING = "linear(0, 0.024, 0.073, 0.141, 0.222, 0.309, 0.4, 0.49, 0.577, 0.658, 0.733, 0.801, 0.86, 0.911, 0.953, 0.989, 1.017, 1.038, 1.054, 1.064, 1.071, 1.074, 1.074, 1.071, 1.067, 1.062, 1.056, 1.049, 1.042, 1.036, 1.029, 1.023, 1.018, 1.013, 1.009, 1.006, 1.003, 1, 0.998, 0.997, 1)";

export interface FloatItem { id: string; reaction: Reaction; name: string }

/** Reactions floating up from the bottom of the call: buoyant, swaying, fading (lib/physics/motion.ts). */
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
        className={`call-btn inline-flex size-12 shrink-0 items-center justify-center rounded-full text-[1.35rem] transition-colors ${open ? "call-btn-on" : ""}`}>
        <span aria-hidden="true">🍀</span>
      </button>
      {open && (
        <div role="group" aria-label="Pick a reaction" className="reaction-tray call-panel absolute bottom-[4.25rem] left-1/2 z-30 flex -translate-x-1/2 gap-1 rounded-full p-1.5">
          {(Object.keys(REACTIONS) as Reaction[]).map((r) => (
            <button key={r} type="button" aria-label={REACTION_NAMES[r]} title={REACTION_NAMES[r]}
              onClick={() => {
                const now = Date.now();
                if (now - lastSent.current < REACTION_GAP_MS) return;
                lastSent.current = now;
                onReact(r);
              }}
              className="reaction-pick inline-flex size-11 items-center justify-center rounded-full text-[1.5rem]">
              <span aria-hidden="true">{REACTIONS[r]}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Tiles move like objects (FLIP): when the layout changes (someone joins or leaves, a screen is shared),
 * each tile starts where it was and springs to its new place; a new tile grows in.
 */
export function useTileFlip(ref: RefObject<HTMLElement | null>, layoutKey: string) {
  const rects = useRef(new Map<string, DOMRect>());
  useLayoutEffect(() => {
    const grid = ref.current;
    if (!grid) return;
    const tiles = Array.from(grid.querySelectorAll<HTMLElement>("[data-tile]"));
    const next = new Map(tiles.map((el) => [el.dataset.tile!, el.getBoundingClientRect()] as const));
    const first = rects.current.size === 0;
    if (!first && !reduced()) {
      for (const el of tiles) {
        const before = rects.current.get(el.dataset.tile!);
        const after = next.get(el.dataset.tile!)!;
        const frames: Keyframe[] = before
          ? [{ transformOrigin: "0 0", transform: `translate(${before.left - after.left}px, ${before.top - after.top}px) scale(${before.width / after.width}, ${before.height / after.height})` }, { transformOrigin: "0 0", transform: "none" }]
          : [{ opacity: 0, transform: "scale(0.92)" }, { opacity: 1, transform: "none" }];
        if (before && Math.abs(before.left - after.left) < 1 && Math.abs(before.top - after.top) < 1 && Math.abs(before.width - after.width) < 1) continue;
        try {
          el.animate(frames, { duration: 600, easing: SPRING });
        } catch {
          el.animate(frames, { duration: 450, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" });
        }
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
