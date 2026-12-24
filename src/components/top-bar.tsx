import type { ReactNode } from "react";

/** The top bar: the wordmark and a page's links, on the sky. It scrolls away with the page. */
export function TopBar({ children }: { children: ReactNode }) {
  return (
    <header className="site-header">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-2 gap-y-1 px-3 pt-3 pb-1 sm:px-6">
        {children}
      </div>
    </header>
  );
}
