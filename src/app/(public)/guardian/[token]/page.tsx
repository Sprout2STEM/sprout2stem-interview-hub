import { requestNow } from "@/lib/time";
import type { Metadata } from "next";
import { GuardianForm } from "./guardian-form";
import { SimpleMarkdown } from "@/components/simple-markdown";
import { Alert } from "@/components/ui";
import { currentNotice } from "@/lib/applicant/privacy";
import { hashGuardianToken } from "@/lib/crypto";
import { withApplicant } from "@/lib/db/context";
import { formatDate } from "@/lib/format";

export const metadata: Metadata = { title: "For parents and guardians", referrer: "no-referrer" };
export const dynamic = "force-dynamic";

export default async function GuardianPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const valid = /^[A-Za-z0-9_-]{30,60}$/.test(token);
  const data = valid ? await withApplicant(null, async (tx) => {
    const [info] = await tx<{ applicant_first_name: string; expires_at: Date; acknowledged: boolean; notice_version: string }[]>`
      select * from hub.guardian_token_info(${hashGuardianToken(token)})`;
    const notice = await currentNotice(tx, "guardian");
    return { info, notice };
  }) : null;

  if (!data?.info) {
    return <div className="mx-auto max-w-2xl px-4 py-12 sm:px-6"><h1 className="text-[2rem]">This link isn&apos;t valid</h1><p className="mt-3 text-ink-2">It may have been mistyped or replaced by a newer email. Ask the applicant to send a new one from their account.</p></div>;
  }
  const { info, notice } = data;
  const expired = new Date(info.expires_at).getTime() < requestNow();
  return (
    <div className="mx-auto max-w-2xl px-4 py-12 sm:px-6">
      <h1 className="text-[2rem]">{info.applicant_first_name} applied to Sprout2STEM</h1>
      <p className="mt-3 text-ink-2">
        {info.applicant_first_name} listed you as a parent or guardian. Please read how interviews work and how information is handled, then acknowledge below.
      </p>
      {notice.status !== "approved" && <div className="mt-6"><Alert tone="warning" title="Draft notice">This information is waiting for review by an adult adviser.</Alert></div>}
      <div className="mt-8 rounded-[var(--radius-panel)] border border-line bg-surface p-5 text-ink-2"><SimpleMarkdown source={notice.body_md} /></div>
      <div className="mt-8">
        {info.acknowledged ? <Alert tone="success" title="Already acknowledged">Thank you. {info.applicant_first_name} can now take part in their interview.</Alert>
          : expired ? <Alert tone="warning" title="This link has expired">Ask {info.applicant_first_name} to send a new email from their account.</Alert>
          : <GuardianForm token={token} firstName={info.applicant_first_name} expires={formatDate(info.expires_at)} />}
      </div>
    </div>
  );
}
