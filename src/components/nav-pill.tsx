"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { cx } from "./ui";

/**
 * A link in the floating top bar: a pill, and the page you're on gets a green tint, a lime
 * underline and aria-current="page". `exact` for a section's front page (/admin), so its
 * sub-pages light up their own link instead; `also` adds pages that belong to it (/admin/requests/).
 */
export function NavPill({ href, children, exact = false, also }: { href: string; children: ReactNode; exact?: boolean; also?: string }) {
  const pathname = usePathname();
  const active = (exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`)) || (!!also && pathname.startsWith(also));
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cx(
        "relative inline-flex min-h-11 items-center rounded-full px-4 text-[0.95rem] font-semibold whitespace-nowrap no-underline transition-colors",
        active
          ? "bg-sprout/15 text-white after:absolute after:inset-x-4 after:bottom-1.5 after:h-0.5 after:rounded-full after:bg-lime"
          : "text-ink-2 hover:bg-white/[0.07] hover:text-white",
      )}
    >
      {children}
    </Link>
  );
}
