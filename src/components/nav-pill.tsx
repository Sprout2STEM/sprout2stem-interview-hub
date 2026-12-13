"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { cx } from "./ui";

/**
 * A link in the top bar, styled as a tab: the page you're on gets dark text, a green underline
 * and aria-current="page". `exact` for a section's front page (/admin), so its
 * sub-pages light up their own link instead; `also` adds pages that belong to it (/admin/requests/).
 */
export function NavPill({ href, children, exact = false, also }: { href: string; children: ReactNode; exact?: boolean; also?: string }) {
  const pathname = usePathname();
  const active = (exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`)) || (!!also && pathname.startsWith(also));
  // Up to a page above this one slides back; anywhere else slides forward (page-fade.tsx).
  const up = href === "/" || (pathname !== href && pathname.startsWith(`${href}/`));
  return (
    <Link
      href={href}
      transitionTypes={[up ? "nav-back" : "nav-forward"]}
      aria-current={active ? "page" : undefined}
      className={cx(
        "relative inline-flex min-h-11 items-center rounded-md px-3 text-[0.95rem] font-medium whitespace-nowrap no-underline transition-colors",
        active
          ? "text-ink after:absolute after:inset-x-3 after:bottom-0.5 after:h-0.5 after:rounded-full after:bg-leaf"
          : "text-ink-2 hover:bg-sunken hover:text-ink",
      )}
    >
      {children}
    </Link>
  );
}
