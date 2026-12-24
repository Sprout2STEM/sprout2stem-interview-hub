import Link from "next/link";
import { Wordmark } from "@/components/brand";
import { NavPill } from "@/components/nav-pill";
import { Seabed } from "@/components/sea/shapes";
import { ShoreExceptHome } from "@/components/sea/shore-except-home";
import { TopBar } from "@/components/top-bar";

export default function PublicLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <TopBar>
        <Wordmark />
        <nav aria-label="Main">
          <NavPill href="/apply">Request an interview</NavPill>
        </nav>
      </TopBar>
      <ShoreExceptHome />
      <main id="main" tabIndex={-1} className="flex-1 outline-none">{children}</main>
      <Seabed>
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-6 sm:px-6">
          <p>Sprout2STEM is a student-led STEM organization.</p>
          <Link href="/privacy">Privacy notice</Link>
        </div>
      </Seabed>
    </div>
  );
}
