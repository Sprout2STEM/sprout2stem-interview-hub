import { redirect } from "next/navigation";
import { HubNav } from "./hub-nav";
import { Wordmark } from "@/components/brand";
import { signOut } from "@/app/sign-out-action";
import { getViewer, roleLabel } from "@/lib/auth/viewer";

export default async function HubLayout({ children }: { children: React.ReactNode }) {
  const viewer = await getViewer();
  if (!viewer) redirect("/sign-in?next=/hub");
  if (!viewer.staff) redirect("/portal");
  const roles = viewer.staff.roles.map((r) => r.role);
  const primaryRole = roles[0];

  return (
    <div className="min-h-[calc(100dvh-2.5rem)] lg:grid lg:grid-cols-[15.5rem_1fr]">
      <aside className="border-b border-line bg-surface lg:sticky lg:top-0 lg:h-dvh lg:border-b-0 lg:border-r">
        <div className="flex items-center justify-between gap-3 px-4 py-3 lg:block lg:px-5 lg:py-5">
          <Wordmark href="/hub" sub="Staff hub" />
          <details className="group lg:hidden">
            <summary className="cursor-pointer list-none rounded-[var(--radius-control)] border border-line-strong px-3 py-2 font-semibold">Menu</summary>
            <div className="absolute left-0 right-0 z-30 mt-3 border-b border-line bg-surface px-4 pb-4 shadow-sm">
              <HubNav roles={roles} />
            </div>
          </details>
        </div>
        <div className="hidden lg:flex lg:h-[calc(100dvh-5.5rem)] lg:flex-col lg:justify-between lg:px-3 lg:pb-4">
          <HubNav roles={roles} />
          <div className="border-t border-line px-2 pt-3 text-sm">
            <p className="font-semibold">{viewer.staff.displayName}</p>
            <p className="text-ink-3">{primaryRole ? roleLabel(primaryRole) : "Staff"}{roles.length > 1 && ` +${roles.length - 1}`}</p>
            <form action={signOut} className="mt-2">
              <button className="font-semibold text-ink-2 hover:text-ink">Sign out</button>
            </form>
          </div>
        </div>
      </aside>
      <main id="main" className="min-w-0 px-4 py-6 sm:px-6 lg:px-10 lg:py-8">
        <div className="mx-auto max-w-6xl">{children}</div>
      </main>
    </div>
  );
}
