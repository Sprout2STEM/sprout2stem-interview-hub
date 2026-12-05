import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { VerifyTotpForm } from "./verify-form";
import { PageHeader } from "@/components/ui";
import { getViewer } from "@/lib/auth/viewer";

export const metadata: Metadata = { title: "Two-step sign-in" };

export default async function VerifyPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const viewer = await getViewer();
  if (!viewer?.staff) redirect("/sign-in?next=/hub");
  if (!viewer.totpEnrolled) redirect("/hub/security/setup");
  if (viewer.session.mfaVerifiedAt) redirect("/hub");
  const { next } = await searchParams;
  return (
    <div className="max-w-md">
      <PageHeader title="Two-step sign-in" description="Enter the 6-digit code from your authenticator app, or one of your recovery codes." />
      <VerifyTotpForm next={next ?? "/hub"} />
    </div>
  );
}
