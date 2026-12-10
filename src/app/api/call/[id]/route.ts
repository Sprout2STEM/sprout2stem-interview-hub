import { NextResponse } from "next/server";
import { z } from "zod";
import { getViewer, type Viewer } from "@/lib/auth/viewer";
import { withApplicant, withStaff, type Tx } from "@/lib/db/context";
import { isSameOrigin } from "@/lib/http";

/**
 * Relays the setup messages for an in-Hub video call (WebRTC). The browsers send audio and video
 * directly to each other; this endpoint only passes small messages between the people the database
 * allows in the call (hub.call_member: assigned interviewers in the waiting room, and the applicant
 * once admitted). Recording happens only in the host's browser, with the applicant's consent.
 */
const NO_STORE = { "Cache-Control": "no-store" };
const id = z.uuid();
const description = z.object({ type: z.enum(["offer", "answer"]), sdp: z.string().min(1).max(15_000) });
const candidate = z.object({
  candidate: z.string().max(1_000),
  sdpMid: z.string().max(64).nullish(),
  sdpMLineIndex: z.number().int().min(0).max(64).nullish(),
  usernameFragment: z.string().max(256).nullish(),
});
const message = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("join"), to: z.uuid().nullish(), payload: z.object({ reply: z.boolean().optional() }).optional() }),
  z.object({ kind: z.literal("leave"), to: z.uuid().nullish() }),
  z.object({ kind: z.literal("offer"), to: z.uuid(), payload: description }),
  z.object({ kind: z.literal("answer"), to: z.uuid(), payload: description }),
  z.object({ kind: z.literal("candidate"), to: z.uuid(), payload: candidate }),
  // Recording on/off, from the interview's staff only (the database refuses anyone else, and refuses
  // "on" until the applicant has agreed).
  z.object({ kind: z.literal("state"), payload: z.object({ recording: z.boolean() }) }),
]);

function run(viewer: Viewer) {
  return <T>(fn: (tx: Tx) => Promise<T>) => (viewer.staff ? withStaff(viewer.userId, fn) : withApplicant(viewer.userId, fn));
}

/** Short name shown on the other people's screens, decided here rather than by the browser. */
async function label(viewer: Viewer, tx: Tx): Promise<string> {
  if (viewer.staff) {
    const [first, last] = viewer.staff.displayName.split(" ");
    return `${first ?? "Interviewer"}${last ? ` ${last[0]}.` : ""}`;
  }
  const [p] = await tx<{ name: string }[]>`select coalesce(preferred_name, first_name) as name from hub.applicant_profiles where user_id = ${viewer.userId}`;
  return p?.name ?? "Applicant";
}

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const viewer = await getViewer();
  if (!viewer) return NextResponse.json({ code: "signed_out" }, { status: 401, headers: NO_STORE });
  const interview = id.safeParse((await ctx.params).id);
  const after = z.coerce.number().int().min(0).safeParse(new URL(req.url).searchParams.get("after") ?? "0");
  if (!interview.success || !after.success) return NextResponse.json({ code: "invalid" }, { status: 400, headers: NO_STORE });
  const result = await run(viewer)(async (tx) => {
    const [m] = await tx<{ ok: boolean }[]>`select hub.call_member(${interview.data}) as ok`;
    if (!m?.ok) return null;
    return tx<{ id: string; from_user: string; kind: string; payload: unknown }[]>`select * from hub.call_fetch(${interview.data}, ${after.data})`;
  });
  if (!result) return NextResponse.json({ code: "not_in_call" }, { status: 403, headers: NO_STORE });
  return NextResponse.json({ me: viewer.userId, signals: result.map((s) => ({ ...s, id: Number(s.id) })) }, { headers: NO_STORE });
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!isSameOrigin(req)) return NextResponse.json({ code: "forbidden" }, { status: 403 });
  const viewer = await getViewer();
  if (!viewer) return NextResponse.json({ code: "signed_out" }, { status: 401 });
  const interview = id.safeParse((await ctx.params).id);
  const body = message.safeParse(await req.json().catch(() => null));
  if (!interview.success || !body.success) return NextResponse.json({ code: "invalid" }, { status: 400 });
  const msg = body.data;
  try {
    await run(viewer)(async (tx) => {
      const payload = msg.kind === "join"
        ? { label: await label(viewer, tx), role: viewer.staff ? "interviewer" : "applicant", reply: msg.payload?.reply === true }
        : msg.kind === "leave" ? {} : msg.payload;
      await tx`select hub.call_send(${interview.data}, ${"to" in msg ? msg.to ?? null : null}, ${msg.kind}, ${tx.json(payload as never)})`;
    });
  } catch (e) {
    const m = (e as Error).message;
    if (m.includes("not_authorized")) return NextResponse.json({ code: "not_in_call" }, { status: 403 });
    if (m.includes("rate_limited")) return NextResponse.json({ code: "slow_down" }, { status: 429 });
    if (m.includes("recording_needs_consent")) return NextResponse.json({ code: "needs_consent" }, { status: 409 });
    throw e;
  }
  return NextResponse.json({ ok: true });
}
