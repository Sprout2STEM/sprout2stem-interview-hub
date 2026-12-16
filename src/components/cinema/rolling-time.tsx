"use client";

import { useLayoutEffect, useRef } from "react";

/**
 * The chip's clock with digits that roll to the next like an odometer, overshooting a little and
 * settling (a springy curve on a CSS transition, `.roll-col` in globals.css). 9 → 0 rolls forward,
 * then snaps back to the top unseen. Decorative: the plain time beside it (`[data-clock]`) is what
 * screen readers and the tests read. With reduced motion the digits simply change.
 */
const COLUMN = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "0"];

function Digit({ value }: { value: number }) {
  const col = useRef<HTMLSpanElement>(null);
  const prev = useRef<number | null>(null);
  useLayoutEffect(() => {
    const el = col.current;
    if (!el) return;
    const from = prev.current;
    prev.current = value;
    const snapTo = (d: number) => {
      el.classList.add("roll-snap");
      el.style.setProperty("--d", String(d));
      void el.offsetHeight; // apply before the transition comes back
      el.classList.remove("roll-snap");
    };
    if (from === null) return snapTo(value);
    if (from === 9 && value === 0) {
      el.style.setProperty("--d", "10");
      const done = () => snapTo(0);
      el.addEventListener("transitionend", done, { once: true });
      return () => el.removeEventListener("transitionend", done);
    }
    el.style.setProperty("--d", String(value));
  }, [value]);
  return (
    <span className="roll">
      <span ref={col} className="roll-col">{COLUMN.map((d, i) => <i key={i}>{d}</i>)}</span>
    </span>
  );
}

export function RollingTime({ text }: { text: string }) {
  // Keyed from the right, so a new leading digit (9 → 10 o'clock) doesn't disturb the others.
  const chars = [...text];
  return (
    <span aria-hidden="true" className="roll-time">
      {chars.map((c, i) => {
        const key = chars.length - i;
        return /\d/.test(c) ? <Digit key={key} value={Number(c)} /> : <span key={key} className="roll-fixed">{c === " " || c === " " ? " " : c}</span>;
      })}
    </span>
  );
}
