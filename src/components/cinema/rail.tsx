"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { Art, ART_WIDTHS } from "./art";
import { glide, nearestStop, pendulumAtRest, rubber, stepPendulum, type Pendulum } from "@/lib/physics/motion";
import { settled, stepSpringWith, type SpringState } from "@/lib/spring";

export interface RailStep {
  title: string;
  detail?: ReactNode;
  state: "done" | "current" | "upcoming" | "stopped";
}

const NUMERALS = ["I", "II", "III", "IV"];
const STATE_WORDS = { done: "completed", current: "happening now", upcoming: "not started", stopped: "stopped" } as const;
const LEAVES = 12;
// The vine winds round the rod: a wave across the full width (viewBox 1000 × 30, stretched to fit).
const VINE = Array.from({ length: 201 }, (_, i) => `${i ? "L" : "M"}${i * 5} ${(15 + 8 * Math.sin((i / 200) * Math.PI * 2 * 14)).toFixed(2)}`).join(" ");
const leafAt = (i: number) => (i + 0.5) / LEAVES;

/**
 * Frame 2, the cinema skill's "Timeline Rail": the round's four chapters on a lit rail. On wide
 * screens with motion allowed, the section stays put while scrolling slides the chapters sideways;
 * the card it reaches lights up, passed cards dim, the next stays soft. The cards hang from the rail
 * rod on cords and swing as pendulums when the rail speeds up or slows down; a vine grows along the
 * rod as you travel, trailing on a spring. The rail can also be grabbed with the mouse: drag it, let
 * go and it glides (slowing with friction) and settles on the nearest chapter; past either end it
 * stretches like a rubber band and springs back (src/lib/physics/motion.ts). Everywhere else it's a
 * plain list, the same content in the same order. Transforms are set through the CSS object model.
 */
export function Rail({ steps, label, header }: { steps: RailStep[]; label: string; header: ReactNode }) {
  const section = useRef<HTMLElement>(null);
  const track = useRef<HTMLOListElement>(null);
  const fill = useRef<HTMLDivElement>(null);
  const vine = useRef<SVGPathElement>(null);
  const leaves = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const sec = section.current;
    const list = track.current;
    const bar = fill.current;
    const path = vine.current;
    const leafBox = leaves.current;
    if (!sec || !list || !bar || !path || !leafBox) return;
    const wide = window.matchMedia("(min-width: 64rem)");
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    const cards = Array.from(list.children) as HTMLElement[];
    const leafEls = Array.from(leafBox.children) as HTMLElement[];
    let travel = 0;
    let shown = 0;
    let frame = 0;
    let last = 0;
    // Physics state.
    let x = 0, vx = 0, ax = 0; // the track's position (px), speed and acceleration
    const swings: Pendulum[] = cards.map(() => ({ angle: 0, speed: 0 }));
    let vineS: SpringState = { x: 0, v: 0 };
    const leafS: SpringState[] = leafEls.map(() => ({ x: 0, v: 0 }));
    let over: SpringState = { x: 0, v: 0 }; // the rubber band's stretch (drag px past an end)
    let dragging = false, gliding = 0;
    let snapping: number | null = null;
    let lastX = 0, lastT = 0, dragV = 0;

    const span = () => sec.offsetHeight - window.innerHeight;
    const top = () => sec.getBoundingClientRect().top + window.scrollY;
    const target = () => {
      const s = span();
      return s > 0 ? Math.min(1, Math.max(0, (window.scrollY - top()) / s)) : 0;
    };
    const scrollToP = (p: number) => window.scrollTo({ top: top() + Math.max(0, Math.min(1, p)) * span(), behavior: "instant" });
    const scrollPerPx = () => (travel > 0 ? span() / travel : 0);

    const paint = (p: number) => {
      list.style.setProperty("transform", `translate3d(${(-p * travel + rubber(over.x)).toFixed(1)}px, 0, 0)`);
      bar.style.setProperty("transform", `scaleX(${p.toFixed(4)})`);
      const reached = Math.round(p * (cards.length - 1));
      cards.forEach((card, i) => (card.dataset.state = i < reached ? "past" : i === reached ? "lit" : "ahead"));
    };
    const physics = (dt: number) => {
      // The track's acceleration swings the hanging cards.
      const nx = -shown * travel + rubber(over.x);
      const nv = dt > 0 ? (nx - x) / dt : 0;
      ax += ((dt > 0 ? (nv - vx) / dt : 0) - ax) * 0.35;
      x = nx;
      vx = nv;
      cards.forEach((card, i) => {
        swings[i] = stepPendulum(swings[i]!, dt, Math.max(-20000, Math.min(20000, ax)));
        card.style.setProperty("--swing", `${(-swings[i]!.angle).toFixed(2)}deg`);
      });
      // The vine trails the travel on a soft spring; each leaf unfurls when it's reached.
      vineS = stepSpringWith(vineS, shown, dt, 40, 0.55);
      const grown = Math.max(0, Math.min(1, vineS.x));
      path.style.setProperty("stroke-dashoffset", (1 - grown).toFixed(4));
      leafEls.forEach((leaf, i) => {
        leafS[i] = stepSpringWith(leafS[i]!, grown >= leafAt(i) ? 1 : 0, dt, 180, 0.45);
        leaf.style.setProperty("scale", Math.max(0, leafS[i]!.x).toFixed(3));
      });
      sec.dataset.vine = grown.toFixed(3);
      // The rubber band springs back when not held.
      if (!dragging) over = stepSpringWith(over, 0, dt, 170, 0.8);
    };
    const busy = () =>
      dragging || gliding !== 0 || snapping !== null || Math.abs(target() - shown) > 0.0005 || !settled(over, 0, 0.3) ||
      !swings.every(pendulumAtRest) || !settled(vineS, shown, 0.002) || leafS.some((s, i) => !settled(s, vineS.x >= leafAt(i) ? 1 : 0, 0.01));

    // The camera eases toward where the scroll says it should be (directly while dragging). Timed by
    // the clock, not by frames, so it moves at the same speed on any screen.
    const tick = (now: number) => {
      const dt = last ? Math.min((now - last) / 1000, 0.25) : 1 / 60;
      last = now;
      if (gliding !== 0) {
        // Thrown: keep going, slowing with friction; at an end the rest becomes a bounce.
        const p = target();
        if ((p <= 0 && gliding > 0) || (p >= 1 && gliding < 0)) {
          over = { x: over.x, v: over.v + gliding * 0.6 };
          gliding = 0;
        } else {
          window.scrollBy({ top: -gliding * dt * scrollPerPx(), behavior: "instant" });
          gliding = glide(gliding, dt);
          if (Math.abs(gliding) < 40) {
            snapping = nearestStop(target(), cards.length, -gliding);
            gliding = 0;
          }
        }
      } else if (snapping !== null) {
        const p = target();
        const next = p + (snapping - p) * (1 - Math.exp(-dt * 8));
        if (Math.abs(snapping - next) < 0.001) {
          scrollToP(snapping);
          snapping = null;
        } else scrollToP(next);
      }
      const goal = target();
      shown = dragging ? goal : shown + (goal - shown) * (1 - Math.exp(-dt * 10));
      if (Math.abs(goal - shown) < 0.0005) shown = goal;
      physics(dt);
      paint(shown);
      frame = busy() ? requestAnimationFrame(tick) : 0;
      if (!frame) last = 0;
    };
    const wake = () => {
      if (!frame && sec.dataset.mode === "slide") frame = requestAnimationFrame(tick);
    };
    const stopThrow = () => {
      gliding = 0;
      snapping = null;
    };

    const onDown = (e: PointerEvent) => {
      if (sec.dataset.mode !== "slide" || e.pointerType !== "mouse" || e.button !== 0) return;
      e.preventDefault(); // no text selection while dragging
      list.setPointerCapture(e.pointerId);
      dragging = true;
      stopThrow();
      lastX = e.clientX;
      lastT = performance.now();
      dragV = 0;
      sec.dataset.dragging = "true";
      wake();
    };
    const onMove = (e: PointerEvent) => {
      if (!dragging) return;
      const now = performance.now();
      const dx = e.clientX - lastX;
      const dt = Math.max(1, now - lastT) / 1000;
      dragV += (dx / dt - dragV) * 0.4;
      lastX = e.clientX;
      lastT = now;
      const p = target();
      if (over.x !== 0 || (p <= 0 && dx > 0) || (p >= 1 && dx < 0)) {
        // Past an end the drag stretches the rail instead of scrolling (and can pull back to the end).
        const next = over.x + dx;
        over = { x: over.x !== 0 && Math.sign(next) !== Math.sign(over.x) ? 0 : next, v: 0 };
      } else window.scrollBy({ top: -dx * scrollPerPx(), behavior: "instant" });
      wake();
    };
    const onUp = (e: PointerEvent) => {
      if (!dragging) return;
      dragging = false;
      delete sec.dataset.dragging;
      if (list.hasPointerCapture(e.pointerId)) list.releasePointerCapture(e.pointerId);
      if (performance.now() - lastT > 80) dragV = 0; // held still before letting go
      if (Math.abs(over.x) < 1 && Math.abs(dragV) > 60) gliding = Math.max(-4000, Math.min(4000, dragV));
      else if (Math.abs(over.x) < 1) snapping = nearestStop(target(), cards.length);
      wake();
    };

    const layout = () => {
      cancelAnimationFrame(frame);
      frame = 0;
      last = 0;
      if (wide.matches && !reduce.matches) {
        sec.dataset.mode = "slide";
        travel = Math.max(0, list.scrollWidth - window.innerWidth);
        sec.style.setProperty("height", `${Math.round(window.innerHeight + travel * 2.2)}px`);
        shown = target();
        vineS = { x: shown, v: 0 };
        leafEls.forEach((_, i) => (leafS[i] = { x: shown >= leafAt(i) ? 1 : 0, v: 0 }));
        x = -shown * travel;
        physics(0);
        paint(shown);
      } else {
        delete sec.dataset.mode;
        sec.style.removeProperty("height");
        list.style.removeProperty("transform");
        bar.style.removeProperty("transform");
        cards.forEach((card) => {
          delete card.dataset.state;
          card.style.removeProperty("--swing");
        });
      }
    };

    const onScroll = () => wake();
    layout();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("wheel", stopThrow, { passive: true });
    window.addEventListener("touchstart", stopThrow, { passive: true });
    window.addEventListener("keydown", stopThrow);
    list.addEventListener("pointerdown", onDown);
    list.addEventListener("pointermove", onMove);
    list.addEventListener("pointerup", onUp);
    list.addEventListener("pointercancel", onUp);
    window.addEventListener("resize", layout);
    wide.addEventListener("change", layout);
    reduce.addEventListener("change", layout);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("wheel", stopThrow);
      window.removeEventListener("touchstart", stopThrow);
      window.removeEventListener("keydown", stopThrow);
      list.removeEventListener("pointerdown", onDown);
      list.removeEventListener("pointermove", onMove);
      list.removeEventListener("pointerup", onUp);
      list.removeEventListener("pointercancel", onUp);
      window.removeEventListener("resize", layout);
      wide.removeEventListener("change", layout);
      reduce.removeEventListener("change", layout);
    };
  }, []);

  return (
    <section ref={section} data-rail data-no-snow aria-labelledby="timeline-title" className="relative">
      <div className="rail-sticky">
        <div className="mx-auto w-full max-w-6xl px-4 sm:px-6">{header}</div>
        <div className="mt-8">
          {/* The rod the chapters hang from, with the vine growing along it (wide screens). */}
          <div className="rail-bar" aria-hidden="true">
            <div ref={fill} className="rail-fill" />
            <svg viewBox="0 0 1000 30" preserveAspectRatio="none" className="rail-vine" focusable="false">
              <path ref={vine} d={VINE} pathLength={1} />
            </svg>
            <span ref={leaves} className="rail-leaves">
              {Array.from({ length: LEAVES }, (_, i) => (
                <span key={i} className={`rail-leaf l${i} ${i % 2 ? "down" : "up"}`}>
                  <svg viewBox="0 0 20 12" focusable="false"><path d="M1 6C5 0 14 0 19 6 14 12 5 12 1 6z" /></svg>
                </span>
              ))}
            </span>
          </div>
          <ol ref={track} aria-label={label} className="rail-track mx-auto max-w-6xl px-4 sm:px-6">
            {steps.map((step, i) => (
              <li key={step.title} className="rail-card">
                <span aria-hidden="true" className="rail-cord" />
                <div className="rail-body card overflow-hidden rounded-[var(--radius-panel)]">
                  <div className="rail-photo relative">
                    <Art name={`clover-${Math.min(i, 3)}`} widths={ART_WIDTHS.stage} width={1600} height={1200}
                      sizes="(min-width: 64rem) 23rem, (min-width: 40rem) 46vw, 92vw" imgClassName="block aspect-[4/3] h-auto w-full object-cover" />
                    <span aria-hidden="true" className="rail-num absolute bottom-3 left-5 z-[1]">{NUMERALS[i]}</span>
                  </div>
                  <div className="px-6 pt-4 pb-6">
                    <h3 className="text-[1.25rem]">
                      {step.title}
                      <span className="sr-only">, {STATE_WORDS[step.state]}</span>
                    </h3>
                    {step.detail && <div className="mt-2 text-ink-2">{step.detail}</div>}
                  </div>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}
