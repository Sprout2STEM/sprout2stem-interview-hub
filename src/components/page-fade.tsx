"use client";

import { usePathname } from "next/navigation";
import { ViewTransition, type ReactNode } from "react";

/**
 * Pages fade softly into each other when you follow a link (React's <ViewTransition>, keyed by
 * the path so each page enters and leaves). The top bar stays put (globals.css). Browsers without
 * View Transitions, Back/Forward and reduced motion simply switch pages.
 */
export function PageFade({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return (
    <ViewTransition key={pathname} enter="page-fade" exit="page-fade" default="none">
      {children}
    </ViewTransition>
  );
}
