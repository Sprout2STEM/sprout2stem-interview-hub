import type { Metadata } from "next";
import { ChangePasswordForm } from "../forms";
import { requireAdmin } from "@/lib/admin/auth";

export const metadata: Metadata = { title: "Settings" };

export default async function AdminSettingsPage() {
  await requireAdmin();
  return (
    <div className="card max-w-xl px-6 py-8 sm:px-8">
      <h1 className="text-[1.75rem] leading-tight sm:text-[2rem]">Settings</h1>
      <h2 className="mt-8 text-xl">Change the admin password</h2>
      <p className="mt-2 text-ink-2">Everyone on the team uses this password. Changing it signs out every other browser.</p>
      <div className="mt-6"><ChangePasswordForm /></div>
    </div>
  );
}
