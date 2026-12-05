import { Wordmark } from "@/components/brand";
import { PortalNav } from "./portal-nav";
import { signOut } from "@/app/sign-out-action";
import { getViewer } from "@/lib/auth/viewer";

export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const viewer = await getViewer();
  return (
    <div className="min-h-[calc(100dvh-2.5rem)]">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <Wordmark href="/portal" sub="Applicant portal" />
          {viewer && (
            <form action={signOut}>
              <button className="text-sm font-semibold text-ink-2 hover:text-ink">Sign out</button>
            </form>
          )}
        </div>
        {viewer?.hasApplicantProfile && <PortalNav />}
      </header>
      <main id="main" className="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-10">
        {children}
      </main>
    </div>
  );
}
