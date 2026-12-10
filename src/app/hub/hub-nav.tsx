"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cx } from "@/components/ui";

type Role = "super_admin" | "president" | "coordinator" | "department_lead" | "interviewer";

const SECTIONS: { label?: string; items: { href: string; label: string; roles?: Role[] }[] }[] = [
  {
    items: [
      { href: "/hub", label: "Home" },
      { href: "/hub/interviews", label: "My interviews" },
      { href: "/hub/meetings", label: "Meetings" },
      { href: "/hub/scheduling", label: "Scheduling" },
    ],
  },
  {
    label: "Recruitment",
    items: [
      { href: "/hub/access", label: "Application access", roles: ["president", "coordinator", "super_admin"] },
      { href: "/hub/responses", label: "Application responses", roles: ["president", "coordinator", "department_lead"] },
      { href: "/hub/requests", label: "Interview requests", roles: ["president", "coordinator", "department_lead"] },
      { href: "/hub/applicants", label: "Applicants", roles: ["president", "coordinator", "department_lead"] },
      { href: "/hub/deliberation", label: "Deliberation", roles: ["president", "department_lead", "coordinator"] },
      { href: "/hub/decisions", label: "Decisions", roles: ["president", "coordinator"] },
      { href: "/hub/analytics", label: "Reports", roles: ["president", "coordinator", "department_lead"] },
    ],
  },
  {
    label: "Setup",
    items: [
      { href: "/hub/application-form", label: "Application form", roles: ["president", "coordinator", "department_lead"] },
      { href: "/hub/cycles", label: "Cycles and settings", roles: ["president", "coordinator", "department_lead"] },
      { href: "/hub/materials", label: "Kits and rubrics", roles: ["president", "coordinator", "department_lead"] },
    ],
  },
  {
    label: "Organization",
    items: [
      { href: "/hub/organization/members", label: "Members and roles", roles: ["super_admin", "president", "coordinator"] },
      { href: "/hub/organization/outbox", label: "Email outbox", roles: ["super_admin", "president", "coordinator"] },
      { href: "/hub/organization/deletions", label: "Data requests", roles: ["super_admin", "president", "coordinator"] },
      { href: "/hub/organization/activity", label: "Activity log", roles: ["super_admin", "president"] },
      { href: "/hub/organization/health", label: "System and usage", roles: ["super_admin", "president", "coordinator"] },
      { href: "/hub/organization/settings", label: "Privacy and launch", roles: ["super_admin", "president"] },
    ],
  },
  { items: [{ href: "/hub/security", label: "My security" }] },
];

export function HubNav({ roles }: { roles: Role[] }) {
  const path = usePathname();
  return (
    <nav aria-label="Staff hub" className="space-y-4">
      {SECTIONS.map((section, i) => {
        const items = section.items.filter((it) => !it.roles || it.roles.some((r) => roles.includes(r)));
        if (items.length === 0) return null;
        return (
          <div key={i}>
            {section.label && <p className="px-2 pb-1 text-sm text-ink-3">{section.label}</p>}
            <ul className="space-y-0.5">
              {items.map((it) => {
                const active = it.href === "/hub" ? path === "/hub" : path === it.href || path.startsWith(it.href + "/");
                return (
                  <li key={it.href}>
                    <Link href={it.href} aria-current={active ? "page" : undefined}
                      // On small screens the menu sits in a <details> that would stay open over the new page.
                      onClick={(e) => e.currentTarget.closest("details")?.removeAttribute("open")}
                      className={cx("block rounded-[var(--radius-control)] px-2 py-1.5 no-underline", active ? "bg-leaf-tint font-semibold text-leaf-dark" : "text-ink-2 hover:bg-sunken hover:text-ink")}>
                      {it.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </nav>
  );
}
