import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TeamCall } from "./team-call";
import { CallMessage } from "@/components/call/meet-call";
import type { InterviewTools, KitQuestion } from "@/components/call/interview-panel";
import { requireAdmin } from "@/lib/admin/auth";
import { inviteUrl, teamInviteUrl } from "@/lib/call/keys";
import { withApplicant } from "@/lib/db/context";
import { joinIsOver } from "@/lib/call/window";
import { meetingUrl } from "@/lib/meetings/links";
import { requestNow } from "@/lib/time";

export const metadata: Metadata = { title: "Call · Admin" };
export const dynamic = "force-dynamic";

interface Info { id: string; request_id: string | null; title: string; status: string; applicant_email: string | null; kind: "interview" | "meeting"; slug: string | null }
interface RubricRow { criterion_id: string; name: string; description: string; levels: { level: number; descriptor: string }[] }

export default async function AdminCallPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requireAdmin();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const [call] = await withApplicant(null, (tx) => tx<Info[]>`select * from hub.admin_call_info(${session}, ${id})`);
  if (!call) notFound();
  const meeting = call.kind === "meeting";
  const backHref = meeting ? "/admin/meetings" : `/admin/requests/${call.request_id}`;
  const backLabel = meeting ? "Back to Meetings" : "Back to the request";
  const back = <a href={backHref} className="call-main-btn inline-flex min-h-11 items-center rounded-full px-6 font-bold no-underline">{backLabel}</a>;
  if (call.status !== "open") return <CallMessage title={meeting ? "This meeting has ended." : "This call has ended."}>{back}</CallMessage>;

  if (meeting) {
    return <TeamCall callId={call.id} title={call.title} backHref={backHref} backLabel={backLabel} meetingUrl={meetingUrl(call.slug!)} />;
  }

  // Joining closes 10 minutes after a booked interview's end (people already in can finish).
  const requestId = call.request_id!;
  const [booked] = await withApplicant(null, (tx) => tx<{ ends_at: Date | null }[]>`select ends_at from hub.admin_request_booking(${session}, ${requestId})`);
  if (joinIsOver(booked?.ends_at, requestNow())) {
    return (
      <CallMessage title="This interview's time is over.">
        <p className="max-w-md text-ink-2">Joining closes 10 minutes after the interview&apos;s end.</p>
        {back}
      </CallMessage>
    );
  }
  const { v, kit, rubric, notes } = await withApplicant(null, async (tx) => {
    const [link] = await tx<{ v: number }[]>`select hub.admin_team_link_version(${session}, ${id}) as v`;
    const kit = await tx<KitQuestion[]>`select position, prompt, guidance, minutes from hub.admin_request_kit(${session}, ${requestId})`;
    const rubric = await tx<RubricRow[]>`select criterion_id, name, description, levels from hub.admin_request_rubric(${session}, ${requestId})`;
    const notes = await tx<{ author: string; body: string }[]>`select author, body from hub.admin_call_notes(${session}, ${requestId})`;
    return { v: link?.v ?? 0, kit, rubric, notes };
  });
  const interview: Omit<InterviewTools, "saveNote"> = {
    requestId,
    kit: kit.map((q) => ({ position: q.position, prompt: q.prompt, guidance: q.guidance, minutes: q.minutes })),
    criteria: rubric.map((c) => ({ id: c.criterion_id, name: c.name, description: c.description, levels: c.levels })),
    notes: notes.map((n) => ({ author: n.author, body: n.body })),
  };
  return (
    <TeamCall callId={call.id} title={call.title} inviteUrl={inviteUrl(call.id)} teamLinkUrl={v > 0 ? teamInviteUrl(call.id, v) : null}
      applicantEmail={call.applicant_email ?? ""} backHref={backHref} backLabel={backLabel} interview={interview} />
  );
}
