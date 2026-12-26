"use client";

import { useSyncExternalStore } from "react";
import { deviceIsStill, onMotionChange, paused, setPaused } from "@/lib/sea/motion";

/** Pauses everything that moves by itself, and starts it again (WCAG 2.2.2). Remembered on this device. */
export function MotionToggle() {
  const off = useSyncExternalStore(onMotionChange, paused, () => false);
  const still = useSyncExternalStore(onMotionChange, deviceIsStill, () => false);
  if (still) return null; // the device already asked for no motion
  const label = off ? "Turn motion on" : "Pause motion";
  return (
    <button type="button" className="motion-toggle" aria-label={label} title={label} onClick={() => setPaused(!off)}>
      <svg viewBox="0 0 12 12" className="px" aria-hidden="true" focusable="false">
        {off ? <path d="M3 1h2v1h2v1h2v2h1v2H9v2H7v1H5v1H3z" fill="currentColor" /> : <path d="M2 1h3v10H2zM7 1h3v10H7z" fill="currentColor" />}
      </svg>
    </button>
  );
}
