import type { Metadata } from "next";
import { ApplicantCall } from "./applicant-call";
import { CallMessage } from "@/components/call/meet-call";
import { inviteHash } from "@/lib/call/keys";
import { withApplicant } from "@/lib/db/context";

export const metadata: Metadata = { title: "Your interview", referrer: "no-referrer" };
export const dynamic = "force-dynamic";

/** The applicant's invite link (/call/<callId>/<key>). The key is checked by the database. */
export default async function InvitePage({ params }: { params: Promise<{ id: string; key: string }> }) {
  const { id, key } = await params;
  const valid = /^[0-9a-f-]{36}$/.test(id) && /^[\w-]{20,100}$/.test(key);
  const [call] = valid
    ? await withApplicant(null, (tx) => tx<{ name: string; status: string }[]>`select * from hub.call_invite_info(${id}, ${inviteHash(key)})`)
    : [];
  if (!call) {
    return (
      <CallMessage title="This link doesn't work.">
        <p className="max-w-md text-white/75">Check that you used the whole link from the email, or ask the Sprout2STEM team for a new one.</p>
      </CallMessage>
    );
  }
  if (call.status !== "open") {
    return (
      <CallMessage title="This call has ended.">
        <p className="max-w-md text-white/75">If you still need to talk with the team, reply to the email your link came in.</p>
      </CallMessage>
    );
  }
  return <ApplicantCall callId={id} inviteKey={key} name={call.name} />;
}
