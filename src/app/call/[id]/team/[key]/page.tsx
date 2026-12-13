import type { Metadata } from "next";
import { GuestCall } from "./guest-call";
import { CallMessage } from "@/components/call/meet-call";
import { teamInviteHash } from "@/lib/call/keys";
import { withApplicant } from "@/lib/db/context";
import { joinIsOver } from "@/lib/call/window";
import { requestNow } from "@/lib/time";

export const metadata: Metadata = { title: "Join an interview", referrer: "no-referrer" };
export const dynamic = "force-dynamic";

/**
 * A team link (/call/<callId>/team/<key>), made inside a call to send to other team members. They
 * give their name and ask to join; an admin in the call lets them in. The key is checked by the
 * database, and a replaced or ended link says so.
 */
export default async function TeamLinkPage({ params }: { params: Promise<{ id: string; key: string }> }) {
  const { id, key } = await params;
  const valid = /^[0-9a-f-]{36}$/.test(id) && /^[\w-]{20,100}$/.test(key);
  const [call] = valid
    ? await withApplicant(null, (tx) => tx<{ title: string; status: string; ends_at: Date | null }[]>`select * from hub.team_invite_info(${id}, ${teamInviteHash(key)})`)
    : [];
  if (!call) {
    return (
      <CallMessage title="This link doesn't work.">
        <p className="max-w-md text-ink-2">Ask the person who sent it for a new one.</p>
      </CallMessage>
    );
  }
  if (call.status !== "open") return <CallMessage title="This call has ended." />;
  if (joinIsOver(call.ends_at, requestNow())) {
    return (
      <CallMessage title="This interview's time is over.">
        <p className="max-w-md text-ink-2">Joining closes 10 minutes after the interview&apos;s end.</p>
      </CallMessage>
    );
  }
  return <GuestCall callId={id} teamKey={key} title={call.title} />;
}
