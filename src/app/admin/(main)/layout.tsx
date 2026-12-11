import type { Metadata } from "next";
import Link from "next/link";
import { adminSignOutAction } from "./actions";
import { Wordmark } from "@/components/brand";
import { SubmitButton } from "@/components/submit-button";
import { adminSessionHash } from "@/lib/admin/auth";

export const metadata: Metadata = { title: { default: "Admin", template: "%s · Admin · Sprout2STEM Interview Hub" } };
export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const signedIn = !!(await adminSessionHash());
  return (
    <div className="flex min-h-[calc(100dvh-2.5rem)] flex-col">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <Wordmark href="/admin" sub="Admin" />
          {signedIn && (
            <nav aria-label="Admin" className="flex flex-wrap items-center gap-5">
              <Link href="/admin" className="font-semibold no-underline">Requests</Link>
              <Link href="/admin/times" className="font-semibold no-underline">Interview times</Link>
              <Link href="/admin/settings" className="font-semibold no-underline">Settings</Link>
              <form action={adminSignOutAction}>
                <SubmitButton variant="quiet" pendingLabel="Signing out…">Sign out</SubmitButton>
              </form>
            </nav>
          )}
        </div>
      </header>
      <main id="main" className="mx-auto w-full max-w-5xl flex-1 px-4 py-10 sm:px-6">
        {children}
      </main>
    </div>
  );
}
