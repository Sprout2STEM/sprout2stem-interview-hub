import type { Metadata } from "next";
import { ApplicantCall } from "./applicant-call";
import { ReloadAt } from "./reload-at";
import { CallMessage } from "@/components/call/meet-call";
import { formatSlot, formatSlotTime, zoneName } from "@/lib/booking/time";
import { inviteHash } from "@/lib/call/keys";
import { withApplicant } from "@/lib/db/context";
import { requestNow } from "@/lib/time";
import { joinIsOver } from "@/lib/call/window";

export const metadata: Metadata = { title: "Your interview", referrer: "no-referrer" };
export const dynamic = "force-dynamic";

/** Joining opens this long before a booked interview (the database enforces it too). */
const OPENS_EARLY_MS = 10 * 60 * 1000;

interface InviteInfo { name: string; status: string; starts_at: Date | null; ends_at: Date | null; timezone: string }

/** The applicant's invite link (/call/<callId>/<key>). The key is checked by the database. */
export default async function InvitePage({ params }: { params: Promise<{ id: string; key: string }> }) {
  const { id, key } = await params;
  const valid = /^[0-9a-f-]{36}$/.test(id) && /^[\w-]{20,100}$/.test(key);
  const [call] = valid
    ? await withApplicant(null, (tx) => tx<InviteInfo[]>`select * from hub.call_invite_info(${id}, ${inviteHash(key)})`)
    : [];
  if (!call) {
    return (
      <CallMessage title="This link doesn't work.">
        <p className="max-w-md text-ink-2">Check that you used the whole link from the email, or ask the Sprout2STEM team for a new one.</p>
      </CallMessage>
    );
  }
  if (call.status !== "open") {
    return (
      <CallMessage title="This call has ended.">
        <p className="max-w-md text-ink-2">If you still need to talk with the team, reply to the email your link came in.</p>
      </CallMessage>
    );
  }
  const opensAt = call.starts_at ? call.starts_at.getTime() - OPENS_EARLY_MS : null;
  if (call.starts_at && opensAt !== null && requestNow() < opensAt) {
    return (
      <CallMessage title={`Your interview starts at ${formatSlotTime(call.starts_at, call.timezone)}`}>
        <p className="max-w-md text-ink-2">{formatSlot(call.starts_at, call.ends_at ?? call.starts_at, call.timezone)} ({zoneName(call.timezone)}).</p>
        <p className="max-w-md text-ink-2">You can join from 10 minutes before. Keep this page open: it gets ready by itself.</p>
        <ReloadAt at={opensAt} />
      </CallMessage>
    );
  }
  if (joinIsOver(call.ends_at, requestNow())) {
    return (
      <CallMessage title="This interview's time is over.">
        <p className="max-w-md text-ink-2">Joining closes 10 minutes after the interview&apos;s end. If you still need to talk with the team, reply to the email your link came in.</p>
      </CallMessage>
    );
  }
  return <ApplicantCall callId={id} inviteKey={key} name={call.name} />;
}
