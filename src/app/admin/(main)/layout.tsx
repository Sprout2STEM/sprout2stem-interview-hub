import type { Metadata } from "next";
import { adminSignOutAction } from "./actions";
import { Wordmark } from "@/components/brand";
import { NavPill } from "@/components/nav-pill";
import { Shore } from "@/components/sea/shapes";
import { SubmitButton } from "@/components/submit-button";
import { TopBar } from "@/components/top-bar";
import { adminSessionHash } from "@/lib/admin/auth";

export const metadata: Metadata = { title: { default: "Admin", template: "%s · Admin · Sprout2STEM Interview Hub" } };
export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const signedIn = !!(await adminSessionHash());
  return (
    <div className="flex min-h-dvh flex-col">
      <TopBar>
        <Wordmark href="/admin" sub="Admin" />
        {signedIn && (
          <nav aria-label="Admin" className="flex flex-wrap items-center gap-1">
            <NavPill href="/admin" exact also="/admin/requests/">Requests</NavPill>
            <NavPill href="/admin/times">Interview times</NavPill>
            <NavPill href="/admin/meetings">Meetings</NavPill>
            <NavPill href="/admin/settings">Settings</NavPill>
            <form action={adminSignOutAction}>
              <SubmitButton variant="quiet" pendingLabel="Signing out…">Sign out</SubmitButton>
            </form>
          </nav>
        )}
      </TopBar>
      <Shore />
      <main id="main" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 pt-6 pb-16 outline-none sm:px-6">{children}</main>
    </div>
  );
}
