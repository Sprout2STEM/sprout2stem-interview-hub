"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { needleAngle } from "@/lib/physics/motion";
import { settled, stepSpringWith, type SpringState } from "@/lib/spring";
import { RollingTime } from "./cinema/rolling-time";

/**
 * The admin pages' small physics (part 4): new requests dropping into the list (#31), counts that
 * roll (#35) and the scorecard dial (#32). Calm and brief; nothing moves with reduced motion. What
 * was last seen is remembered on this device only.
 */
const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const read = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // private mode: nothing to remember
  }
};

/**
 * Requests that arrived since the list was last looked at on this device drop in from above, bounce
 * and settle (the bounce curve, globals.css .row-drop), nudging the rows below them down for a moment.
 */
export function RowDrops({ table }: { table: string }) {
  useEffect(() => {
    const rows = Array.from(document.querySelectorAll<HTMLTableRowElement>(`[data-rows="${table}"] tr[data-created]`));
    if (rows.length === 0) return;
    const newest = Math.max(...rows.map((r) => Date.parse(r.dataset.created!)));
    const seen = Number(read("hub_admin_seen") ?? 0);
    write("hub_admin_seen", String(Math.max(seen, newest)));
    if (!seen || reduced()) return;
    let fresh = 0;
    rows.forEach((row) => {
      if (Date.parse(row.dataset.created!) > seen) {
        row.classList.add("row-drop");
        row.style.setProperty("--i", String(fresh++));
      } else if (fresh > 0) row.classList.add("row-nudge");
    });
  }, [table]);
  return null;
}

const nothing = () => () => {};

/** A count whose digits roll like an odometer from the number last seen on this device to now. */
export function RollingCount({ value, name }: { value: number; name: string }) {
  const key = `hub_count_${name}`;
  const before = useSyncExternalStore(nothing, () => read(key) ?? String(value), () => String(value));
  const [now, setNow] = useState<string | null>(null);
  useEffect(() => {
    const id = window.setTimeout(() => {
      setNow(String(value));
      write(key, String(value));
    }, 150);
    return () => window.clearTimeout(id);
  }, [key, value]);
  return (
    <span className="count-roll" data-count={value}>
      <span className="sr-only">{value}</span>
      <RollingTime text={now ?? before} />
    </span>
  );
}

/**
 * A small dial beside each scorecard criterion (#32): choosing a level swings the needle there on a
 * loose spring, past and back, and it settles. Reads the criterion's own radio buttons.
 */
export function LevelGauge({ name, levels, initial }: { name: string; levels: number; initial?: number }) {
  const needle = useRef<SVGGElement>(null);
  useEffect(() => {
    const hand = needle.current;
    const field = hand?.closest("fieldset");
    if (!hand || !field) return;
    const rest = needleAngle(1, levels) - 25; // before a level is chosen it rests below 1
    let s: SpringState = { x: initial ? needleAngle(initial, levels) : rest, v: 0 };
    let target = s.x;
    let frame = 0, last = 0;
    const paint = () => hand.style.setProperty("rotate", `${s.x.toFixed(2)}deg`);
    const tick = (now: number) => {
      const dt = last ? Math.min((now - last) / 1000, 0.1) : 1 / 60;
      last = now;
      s = stepSpringWith(s, target, dt, 140, 0.22);
      paint();
      frame = settled(s, target, 0.05) ? 0 : requestAnimationFrame(tick);
      if (!frame) last = 0;
    };
    const onChange = (e: Event) => {
      const input = e.target as HTMLInputElement;
      if (input.name !== name || !input.checked) return;
      target = needleAngle(Number(input.value), levels);
      hand.closest("svg")?.setAttribute("data-level", input.value);
      if (reduced()) {
        s = { x: target, v: 0 };
        paint();
      } else if (!frame) frame = requestAnimationFrame(tick);
    };
    paint();
    field.addEventListener("change", onChange);
    return () => {
      cancelAnimationFrame(frame);
      field.removeEventListener("change", onChange);
    };
  }, [name, levels, initial]);
  return (
    <svg viewBox="0 0 64 38" aria-hidden="true" focusable="false" className="level-gauge" data-level={initial ?? ""}>
      <path d="M6 34 A26 26 0 0 1 58 34" className="lg-arc" />
      {Array.from({ length: levels }, (_, i) => {
        const a = ((needleAngle(i + 1, levels) - 90) * Math.PI) / 180;
        return <line key={i} x1={32 + Math.cos(a) * 21} y1={34 + Math.sin(a) * 21} x2={32 + Math.cos(a) * 26} y2={34 + Math.sin(a) * 26} className="lg-tick" />;
      })}
      <g ref={needle} className="lg-needle">
        <line x1="32" y1="34" x2="32" y2="12" />
      </g>
      <circle cx="32" cy="34" r="3.2" className="lg-hub" />
    </svg>
  );
}
