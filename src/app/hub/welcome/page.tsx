import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { acknowledgeConfidentiality } from "../security/actions";
import { SubmitButton } from "@/components/submit-button";
import { PageHeader } from "@/components/ui";
import { requireStaff } from "@/lib/auth/viewer";

export const metadata: Metadata = { title: "Before you start" };

export default async function StaffWelcomePage() {
  const viewer = await requireStaff({ allowSetup: true });
  if (viewer.staff.confidentialityAcknowledged) redirect("/hub");
  return (
    <div className="max-w-2xl">
      <PageHeader title="Before you start" description="You're about to see applicants' personal information and confidential evaluations." />
      <div className="space-y-3 text-ink-2">
        <p>As a member of the recruitment team, you agree to:</p>
        <ul className="list-disc space-y-1.5 pl-5">
          <li>Use applicant information only for Sprout2STEM recruitment, and never share it outside the team.</li>
          <li>Never download, screenshot or copy applicant information to personal accounts or devices.</li>
          <li>Declare a conflict of interest if you know an applicant personally, and step back from their evaluation.</li>
          <li>Score independently and write evidence for every score, as if the applicant might one day read it.</li>
          <li>Never contact an applicant privately. All communication goes through the Hub or the recruitment team.</li>
          <li>Never record an interview.</li>
        </ul>
      </div>
      <form action={acknowledgeConfidentiality} className="mt-8">
        <SubmitButton>I agree</SubmitButton>
      </form>
    </div>
  );
}
