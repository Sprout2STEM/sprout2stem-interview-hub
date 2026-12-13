"use client";

import { usePathname } from "next/navigation";
import { ViewTransition, type ReactNode } from "react";

/**
 * Pages move like a camera travelling between scenes (React's <ViewTransition>, keyed by the path so
 * each page enters and leaves). Links that go deeper carry the "nav-forward" type and the new page
 * slides in from the right; links that go back up carry "nav-back" and it slides in from the left;
 * any other link gets a soft fade (globals.css). The top bar stays put. Browsers without View
 * Transitions, Back/Forward and reduced motion simply switch pages.
 */
const MOVES = { "nav-forward": "nav-forward", "nav-back": "nav-back", default: "page-fade" };

export function PageFade({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return (
    <ViewTransition key={pathname} enter={MOVES} exit={MOVES} default="none">
      {children}
    </ViewTransition>
  );
}
