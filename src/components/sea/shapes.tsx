import type { ReactNode } from "react";
import { MotionToggle } from "./motion-toggle";

/**
 * The pixel sea and sky of the main Sprout2STEM website, redrawn as small SVG shapes: no scripts, no
 * canvas, no picture files. Every shape is decoration, so screen readers skip them all.
 *
 * The cloud, boat and fish shapes come from the main site's public/ocean.js (MIT License, Copyright (c)
 * 2026 Aakshat Hariharan), which adapted them from OpenKrillion (MIT License, Copyright (c) 2026
 * OpenKrillion contributors). The clover is the main site's logo. See THIRD_PARTY_NOTICES.md.
 */
type Box = readonly [x: number, y: number, w: number, h: number];
const boxes = (list: readonly Box[], fill: string) => list.map(([x, y, w, h], i) => <rect key={`${fill}${i}`} x={x} y={y} width={w} height={h} fill={fill} />);

const PUFF: Box[] = [[0, 4, 5, 2], [2, 3, 7, 3], [4, 1, 5, 5], [6, 0, 4, 5], [9, 2, 4, 4], [12, 3, 5, 2], [15, 4, 5, 1], [1, 5, 6, 1], [8, 5, 5, 1]];
const SHADE: Box[] = [[1, 5, 4, 1], [5, 4, 2, 1], [8, 5, 4, 1], [13, 4, 3, 1]];

export function Cloud({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 6" className={`px cloud ${className}`} aria-hidden="true" focusable="false">
      {boxes(PUFF, "#eef8fc")}
      {boxes(SHADE, "#cfe4ec")}
    </svg>
  );
}

const HULL: Box[] = [[0, -5, 2, 3], [1, -6, 3, 5], [3, -4, 23, 3], [4, -1, 20, 1], [5, 0, 18, 1], [23, -5, 4, 2], [26, -7, 4, 1], [25, -6, 3, 2], [10, -10, 10, 1], [11, -9, 2, 5], [17, -9, 2, 5], [14, -20, 1, 11]];
const SAIL: Box[] = [[9, -17, 5, 3], [10, -19, 4, 2], [8, -16, 6, 2], [7, -15, 3, 1]];
const WINDOWS: Box[] = [[13, -9, 1, 3], [16, -9, 1, 3]];

export function Boat({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 -20 30 21" className={`px ${className}`} aria-hidden="true" focusable="false">
      {boxes(HULL, "#0b2436")}
      {boxes(SAIL, "#ff6f91")}
      {boxes(WINDOWS, "#9cc9d8")}
    </svg>
  );
}

export function Fish({ className = "", size = 34 }: { className?: string; size?: number }) {
  return (
    <svg viewBox="-14 -5 23 10" width={size} className={`fish ${className}`} aria-hidden="true" focusable="false">
      <ellipse rx="8" ry="3.5" />
      <path d="M-7 0-14-4V4z" />
      <circle cx="5" cy="-1" r="0.8" fill="#cff6ff" />
    </svg>
  );
}

/** The waterline: a stepped wave with a line of foam, repeating every 240px (globals.css slides it on the home page). */
const CREST = [6, 4, 2, 2, 4, 6, 8, 9, 9, 8];
export function Waves() {
  return (
    <svg className="px wave" aria-hidden="true" focusable="false">
      <pattern id="sea-wave" width="120" height="20" patternUnits="userSpaceOnUse">
        {CREST.map((y, i) => <rect key={`w${i}`} x={i * 12} y={y} width="12" height={20 - y} fill="var(--wave, #1f6c98)" />)}
        {CREST.map((y, i) => <rect key={`f${i}`} x={i * 12} y={y} width="12" height="2" fill="#cff6ff" />)}
      </pattern>
      <rect width="100%" height="100%" fill="url(#sea-wave)" />
    </svg>
  );
}

const STEM_AT = [3, 4, 4, 3, 2, 2, 3, 4, 4, 3];
const LEAF_AT: Box[] = [[5, 3, 2, 1], [0, 8, 2, 1], [5, 13, 2, 1], [1, 17, 2, 1]];
export function Weed({ className = "", light = false }: { className?: string; light?: boolean }) {
  return (
    <svg viewBox="0 0 7 20" className={`px weed ${className}`} aria-hidden="true" focusable="false">
      {STEM_AT.map((x, i) => <rect key={i} x={x} y={i * 2} width="2" height="2" fill={light ? "#2c8a5f" : "#1c6b4e"} />)}
      {boxes(LEAF_AT, light ? "#2c8a5f" : "#1c6b4e")}
    </svg>
  );
}

const LEAF = "M0 -4 C-12 -16 -36 -30 -29 -54 C-24 -70 -5 -66 0 -50 C5 -66 24 -70 29 -54 C36 -30 12 -16 0 -4 Z";
/** The main site's logo: the four-leaf clover on a cream tile. */
export function CloverTile({ className = "size-9" }: { className?: string }) {
  return (
    <svg viewBox="-100 -100 200 212" className={`shrink-0 ${className}`} aria-hidden="true" focusable="false">
      <rect x="-100" y="-94" width="200" height="200" fill="#f4f7e8" stroke="#020814" strokeWidth="14" />
      <path d="M0 0 C6 30 -8 58 -40 82" fill="none" stroke="#020814" strokeWidth="13" strokeLinecap="round" />
      {[-45, 45, 135, 225].map((turn) => <path key={turn} d={LEAF} transform={`rotate(${turn})`} fill="#97c674" stroke="#020814" strokeWidth="7" strokeLinejoin="round" />)}
    </svg>
  );
}

/**
 * The strip of sky and waterline under the top bar, on every page but the home page. The drawn wave is
 * what shows without motion; the living sea (engine.ts) draws a moving one on the canvas over it.
 */
export function Shore() {
  return (
    <>
      <div className="shore">
        <div aria-hidden="true">
          <Cloud className="c1" />
          <Cloud className="c2" />
          <Cloud className="c3" />
          <Cloud className="c4" />
          <Waves />
          <canvas data-sea-sky data-sea-own className="sea-sky" />
        </div>
        <MotionToggle />
      </div>
      <div className="sea-top" aria-hidden="true" />
    </>
  );
}

/** The bottom of the public pages: seaweed on the sea floor, with the footer's words on it. */
export function Seabed({ children }: { children: ReactNode }) {
  return (
    <footer className="seabed">
      <div className="seabed-weed" aria-hidden="true">
        {["w1", "w2", "w3", "w4", "w5", "w6", "w7", "w8"].map((w, i) => <Weed key={w} className={w} light={i % 3 === 1} />)}
        <canvas data-sea-weed data-sea-own className="sea-weed" />
      </div>
      {children}
    </footer>
  );
}
