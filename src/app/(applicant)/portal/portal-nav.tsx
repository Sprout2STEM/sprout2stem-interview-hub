"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cx } from "@/components/ui";

const ITEMS = [
  { href: "/portal", label: "Home" },
  { href: "/portal/application", label: "Application" },
  { href: "/portal/interview", label: "Interview & meeting" },
  { href: "/portal/notifications", label: "Messages" },
  { href: "/portal/account", label: "Account" },
];

export function PortalNav() {
  const path = usePathname();
  return (
    <nav aria-label="Portal" className="mx-auto max-w-3xl overflow-x-auto px-2 sm:px-4">
      <ul className="flex gap-1">
        {ITEMS.map((item) => {
          const active = item.href === "/portal" ? path === "/portal" : path.startsWith(item.href);
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cx(
                  "block whitespace-nowrap border-b-[3px] px-3 py-2.5 font-semibold no-underline",
                  active ? "border-leaf text-ink" : "border-transparent text-ink-3 hover:text-ink",
                )}
              >
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
