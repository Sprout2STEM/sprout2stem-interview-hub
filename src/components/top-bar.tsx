import type { ReactNode } from "react";

/**
 * The Sprout2STEM site's floating glass bar: it holds a page's wordmark and links, and, on wider screens, stays at the
 * top of the window as the page scrolls. A pill on wide screens, a rounded card when it wraps.
 */
export function TopBar({ children }: { children: ReactNode }) {
  return (
    <header className="relative z-30 px-2 pt-2 sm:px-3 sm:pt-3 md:sticky md:top-0 print:static">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-[26px] border border-white/10 bg-paper/80 py-1.5 pr-2 pl-4 shadow-[0_10px_40px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.06)] backdrop-blur-md md:rounded-full">
        {children}
      </div>
    </header>
  );
}
