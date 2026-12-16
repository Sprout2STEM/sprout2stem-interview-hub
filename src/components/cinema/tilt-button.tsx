"use client";

import { useSyncExternalStore } from "react";
import { acceptTilt, subscribeOffer, tiltOffered } from "@/lib/tilt";

/**
 * On an iPhone, a small "Tilt" button in the hero: Apple asks before a page may follow how the phone
 * is tilted, and only after a tap. Once answered (either way) it's remembered on the device and the
 * button goes; Android phones tilt the hero without asking (src/lib/tilt.ts).
 */
export function TiltButton() {
  const offer = useSyncExternalStore(subscribeOffer, tiltOffered, () => false);
  if (!offer) return null;
  return (
    <button type="button" onClick={() => void acceptTilt()} className="sky-tilt absolute top-[4%] right-[3%] z-20 lg:hidden"
      aria-label="Move the picture by tilting your phone">
      <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false" className="size-4">
        <rect x="6" y="2.5" width="8" height="15" rx="1.8" transform="rotate(-14 10 10)" fill="none" stroke="currentColor" strokeWidth="1.6" />
        <path d="M2.5 13.5a8 8 0 0 0 3 3.5M17.5 6.5a8 8 0 0 0-3-3.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
      Tilt
    </button>
  );
}
