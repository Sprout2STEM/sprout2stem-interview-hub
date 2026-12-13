import Link from "next/link";
import { Wordmark } from "@/components/brand";
import { NavPill } from "@/components/nav-pill";
import { PageFade } from "@/components/page-fade";
import { TopBar } from "@/components/top-bar";

export default function PublicLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-[calc(100dvh-2.5rem)] flex-col">
      <TopBar>
        <Wordmark />
        <nav aria-label="Main">
          <NavPill href="/apply">Request an interview</NavPill>
        </nav>
      </TopBar>
      <main id="main" className="flex-1">
        <PageFade>{children}</PageFade>
      </main>
      <footer className="mt-16 border-t border-white/[0.08] bg-paper/60 backdrop-blur-sm">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-6 text-sm text-ink-3 sm:px-6">
          <p>Sprout2STEM is a student-led STEM organization.</p>
          <Link href="/privacy">Privacy notice</Link>
        </div>
      </footer>
    </div>
  );
}
