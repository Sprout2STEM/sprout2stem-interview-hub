"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { Art, ART_WIDTHS } from "./art";

export interface RailStep {
  title: string;
  detail?: ReactNode;
  state: "done" | "current" | "upcoming" | "stopped";
}

const NUMERALS = ["I", "II", "III", "IV"];
const STATE_WORDS = { done: "completed", current: "happening now", upcoming: "not started", stopped: "stopped" } as const;

/**
 * Frame 2, the cinema skill's "Timeline Rail": the round's four chapters on a lit rail. On wide
 * screens with motion allowed, the section stays put while scrolling slides the chapters sideways
 * (the camera "tracks along the rail"); the card it reaches lights up, passed cards dim, the next
 * stays soft, and the rail fills with light behind. Everywhere else it's a plain list, the same
 * content in the same order. Transforms are set through the CSS object model.
 */
export function Rail({ steps, label, header }: { steps: RailStep[]; label: string; header: ReactNode }) {
  const section = useRef<HTMLElement>(null);
  const track = useRef<HTMLOListElement>(null);
  const fill = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const sec = section.current;
    const list = track.current;
    const bar = fill.current;
    if (!sec || !list || !bar) return;
    const wide = window.matchMedia("(min-width: 64rem)");
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    const cards = Array.from(list.children) as HTMLElement[];
    let travel = 0;
    let shown = 0;
    let frame = 0;
    let last = 0;

    const target = () => {
      const top = sec.getBoundingClientRect().top + window.scrollY;
      const span = sec.offsetHeight - window.innerHeight;
      return span > 0 ? Math.min(1, Math.max(0, (window.scrollY - top) / span)) : 0;
    };
    const paint = (p: number) => {
      list.style.setProperty("transform", `translate3d(${(-p * travel).toFixed(1)}px, 0, 0)`);
      bar.style.setProperty("transform", `scaleX(${p.toFixed(4)})`);
      const reached = Math.round(p * (cards.length - 1));
      cards.forEach((card, i) => (card.dataset.state = i < reached ? "past" : i === reached ? "lit" : "ahead"));
    };
    // The camera eases toward where the scroll says it should be, then rests. Timed by the clock,
    // not by frames, so it travels at the same speed on any screen.
    const tick = (now: number) => {
      const dt = last ? Math.min((now - last) / 1000, 0.5) : 1 / 60;
      last = now;
      const goal = target();
      shown += (goal - shown) * (1 - Math.exp(-dt * 10));
      if (Math.abs(goal - shown) < 0.0005) shown = goal;
      paint(shown);
      frame = shown === goal ? 0 : requestAnimationFrame(tick);
      if (!frame) last = 0;
    };
    const wake = () => {
      if (!frame && sec.dataset.mode === "slide") frame = requestAnimationFrame(tick);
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
        paint(shown);
      } else {
        delete sec.dataset.mode;
        sec.style.removeProperty("height");
        list.style.removeProperty("transform");
        bar.style.removeProperty("transform");
        cards.forEach((card) => delete card.dataset.state);
      }
    };

    layout();
    window.addEventListener("scroll", wake, { passive: true });
    window.addEventListener("resize", layout);
    wide.addEventListener("change", layout);
    reduce.addEventListener("change", layout);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", wake);
      window.removeEventListener("resize", layout);
      wide.removeEventListener("change", layout);
      reduce.removeEventListener("change", layout);
    };
  }, []);

  return (
    <section ref={section} data-rail aria-labelledby="timeline-title" className="relative">
      <div className="rail-sticky">
        <div className="mx-auto w-full max-w-6xl px-4 sm:px-6">{header}</div>
        <div className="mt-8">
          <ol ref={track} aria-label={label} className="rail-track mx-auto max-w-6xl px-4 sm:px-6">
            {steps.map((step, i) => (
              <li key={step.title} className="rail-card card overflow-hidden rounded-[var(--radius-panel)]">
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
              </li>
            ))}
          </ol>
          <div className="rail-bar" aria-hidden="true">
            <div ref={fill} className="rail-fill" />
          </div>
        </div>
      </div>
    </section>
  );
}
