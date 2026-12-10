import { NextResponse } from "next/server";
import { z } from "zod";
import { getViewer } from "@/lib/auth/viewer";
import { decryptField } from "@/lib/crypto";
import { withApplicant, withStaff } from "@/lib/db/context";
import { isSameOrigin } from "@/lib/http";

const id = z.uuid();

interface RoomState {
  present_interviewers: number;
  required_interviewers: number;
  applicant_status: string | null;
  applicant_last_seen: Date | null;
}

/** Waiting-room state, polled every few seconds by the applicant and the panel. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const viewer = await getViewer();
  if (!viewer) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  const parsed = id.safeParse((await ctx.params).id);
  if (!parsed.success) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const interviewId = parsed.data;

  if (viewer.staff) {
    const data = await withStaff(viewer.userId, async (tx) => {
      const [s] = await tx<RoomState[]>`select * from hub.room_state(${interviewId})`;
      if (!s) return null;
      const panel = await tx<{ name: string; present: boolean }[]>`
        select sm.display_name as name,
               exists (select 1 from hub.room_presence rp where rp.interview_id = ia.interview_id and rp.user_id = sm.user_id
                       and rp.status = 'present' and rp.last_seen_at > now() - interval '45 seconds') as present
        from hub.interview_assignments ia join hub.staff_members sm on sm.id = ia.staff_member_id where ia.interview_id = ${interviewId}`;
      const [rc] = await tx<{ ok: boolean }[]>`select hub.recording_consented(${interviewId}) as ok`;
      return { ...s, panel, recordingConsent: !!rc?.ok };
    });
    if (!data) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const waitingFresh = data.applicant_last_seen ? Date.now() - new Date(data.applicant_last_seen).getTime() < 45_000 : false;
    return NextResponse.json({
      present: data.present_interviewers, required: data.required_interviewers,
      applicant: data.applicant_status === "waiting" && !waitingFresh ? "away" : data.applicant_status, panel: data.panel,
      recordingConsent: data.recordingConsent,
    }, { headers: { "Cache-Control": "no-store" } });
  }

  const data = await withApplicant(viewer.userId, async (tx) => {
    const [s] = await tx<RoomState[]>`select * from hub.room_state(${interviewId})`;
    if (!s) return null;
    const [link] = await tx<{ link: string | null }[]>`select hub.applicant_meeting_link(${interviewId}) as link`;
    const [rc] = await tx<{ ok: boolean }[]>`select hub.recording_consented(${interviewId}) as ok`;
    return { ...s, link: link?.link ?? null, recordingConsent: !!rc?.ok };
  });
  if (!data) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({
    present: data.present_interviewers, required: data.required_interviewers, status: data.applicant_status,
    meetingUrl: data.applicant_status === "admitted" ? decryptField(data.link) : null,
    recordingConsent: data.recordingConsent,
  }, { headers: { "Cache-Control": "no-store" } });
}

/** Heartbeat / enter / leave. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!isSameOrigin(req)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const viewer = await getViewer();
  if (!viewer) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  const parsed = id.safeParse((await ctx.params).id);
  const body = z.object({ action: z.enum(["heartbeat", "enter", "leave", "consent_recording"]) }).safeParse(await req.json().catch(() => null));
  if (!parsed.success || !body.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const run = viewer.staff ? withStaff.bind(null, viewer.userId) : withApplicant.bind(null, viewer.userId);
  try {
    const result = await run(async (tx) => {
      if (body.data.action === "enter") return (await tx<{ s: string }[]>`select hub.enter_room(${parsed.data}) as s`)[0]?.s;
      if (body.data.action === "consent_recording") { await tx`select hub.consent_to_recording(${parsed.data})`; return "consented"; }
      if (body.data.action === "leave") await tx`select hub.leave_room(${parsed.data})`;
      else await tx`select hub.room_heartbeat(${parsed.data})`;
      return "ok";
    });
    return NextResponse.json({ ok: true, status: result });
  } catch (e) {
    const m = (e as Error).message;
    const code = m.includes("guardian_ack_required") ? "guardian_ack_required" : m.includes("room_closed") ? "room_closed" : m.includes("admission_denied") ? "admission_denied" : "error";
    return NextResponse.json({ ok: false, code }, { status: 409 });
  }
}
