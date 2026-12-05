import Link from "next/link";
import { Wordmark } from "@/components/brand";
import { getViewer } from "@/lib/auth/viewer";

export default async function PublicLayout({ children }: { children: React.ReactNode }) {
  const viewer = await getViewer().catch(() => null);
  return (
    <div className="flex min-h-[calc(100dvh-2.5rem)] flex-col">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <Wordmark />
          <nav aria-label="Account">
            {viewer ? (
              <Link href={viewer.staff ? "/hub" : "/portal"} className="font-semibold no-underline">
                {viewer.staff ? "Open the staff hub" : "Go to your portal"}
              </Link>
            ) : (
              <Link href="/sign-in" className="font-semibold no-underline">
                Sign in
              </Link>
            )}
          </nav>
        </div>
      </header>
      <main id="main" className="flex-1">
        {children}
      </main>
      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-6 text-sm text-ink-3 sm:px-6">
          <p>Sprout2STEM is a student-led STEM organization.</p>
          <Link href="/privacy">Privacy notice</Link>
        </div>
      </footer>
    </div>
  );
}
