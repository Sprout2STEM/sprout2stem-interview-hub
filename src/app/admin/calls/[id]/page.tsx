import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TeamCall } from "./team-call";
import { CallMessage } from "@/components/call/meet-call";
import { requireAdmin } from "@/lib/admin/auth";
import { inviteUrl, teamInviteUrl } from "@/lib/call/keys";
import { withApplicant } from "@/lib/db/context";
import { joinIsOver } from "@/lib/call/window";
import { requestNow } from "@/lib/time";

export const metadata: Metadata = { title: "Interview call · Admin" };
export const dynamic = "force-dynamic";

interface Info { id: string; request_id: string; title: string; status: string; applicant_email: string }

export default async function AdminCallPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requireAdmin();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const [call] = await withApplicant(null, (tx) => tx<Info[]>`select * from hub.admin_call_info(${session}, ${id})`);
  if (!call) notFound();
  const backHref = `/admin/requests/${call.request_id}`;
  if (call.status !== "open") {
    return (
      <CallMessage title="This call has ended.">
        <a href={backHref} className="call-main-btn inline-flex min-h-11 items-center rounded-full px-6 font-bold no-underline">Back to the request</a>
      </CallMessage>
    );
  }
  // Joining closes 10 minutes after a booked interview's end (people already in can finish).
  const [booked] = await withApplicant(null, (tx) => tx<{ ends_at: Date | null }[]>`select ends_at from hub.admin_request_booking(${session}, ${call.request_id})`);
  if (joinIsOver(booked?.ends_at, requestNow())) {
    return (
      <CallMessage title="This interview's time is over.">
        <p className="max-w-md text-ink-2">Joining closes 10 minutes after the interview&apos;s end.</p>
        <a href={backHref} className="call-main-btn inline-flex min-h-11 items-center rounded-full px-6 font-bold no-underline">Back to the request</a>
      </CallMessage>
    );
  }
  const [link] = await withApplicant(null, (tx) => tx<{ v: number }[]>`select hub.admin_team_link_version(${session}, ${id}) as v`);
  const v = link?.v ?? 0;
  return (
    <TeamCall callId={call.id} title={call.title} inviteUrl={inviteUrl(call.id)} teamLinkUrl={v > 0 ? teamInviteUrl(call.id, v) : null}
      applicantEmail={call.applicant_email} backHref={backHref} />
  );
}
