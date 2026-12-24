"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

/**
 * A link in the top bar: the page you're on gets a thick underline and aria-current="page". `exact`
 * for a section's front page (/admin), so its sub-pages light up their own link instead; `also` adds
 * pages that belong to it (/admin/requests/).
 */
export function NavPill({ href, children, exact = false, also }: { href: string; children: ReactNode; exact?: boolean; also?: string }) {
  const pathname = usePathname();
  const active = (exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`)) || (!!also && pathname.startsWith(also));
  return (
    <Link href={href} aria-current={active ? "page" : undefined} className="nav-tab">
      {children}
    </Link>
  );
}
