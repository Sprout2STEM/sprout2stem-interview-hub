import type { Metadata } from "next";
import Link from "next/link";
import { AdminCodeFlow } from "../forms";
import { Alert } from "@/components/ui";
import { adminEmail } from "@/lib/admin/auth";

export const metadata: Metadata = { title: "Reset the admin password" };

export default function AdminForgotPage() {
  const email = adminEmail();
  return (
    <div className="card mx-auto max-w-md rounded-[var(--radius-panel)] px-6 py-8 sm:px-8 sm:py-10">
      <Link href="/admin" transitionTypes={["nav-back"]} className="mb-2 inline-block text-sm text-ink-3 no-underline hover:text-ink">‹ Back to sign-in</Link>
      <h1 className="text-[1.875rem] leading-tight sm:text-[2.25rem]">Reset the admin password</h1>
      <p className="mt-3 text-ink-2">Choosing a new password signs out every browser that used the old one.</p>
      <div className="mt-8">
        {email ? <AdminCodeFlow mode="forgot" email={email} /> : <Alert tone="danger">The admin email address isn&apos;t set up on the server yet.</Alert>}
      </div>
    </div>
  );
}
