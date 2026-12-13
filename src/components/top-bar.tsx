import type { ReactNode } from "react";

/** The top bar: the wordmark and a page's links on a white strip. Sticky from 768px wide. */
export function TopBar({ children }: { children: ReactNode }) {
  return (
    <header className="site-header relative z-30 border-b border-white/[0.07] bg-paper/70 backdrop-blur-md md:sticky md:top-0 print:static">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-6 gap-y-1 px-4 py-2 sm:px-6">
        {children}
      </div>
    </header>
  );
}
