import { NextResponse } from "next/server";
import { z } from "zod";
import { adminSessionHash } from "@/lib/admin/auth";
import { withApplicant } from "@/lib/db/context";
import { isSameOrigin } from "@/lib/http";

/**
 * The last words of an interview note, sent as the call page closes (navigator.sendBeacon in
 * components/call/interview-panel.tsx). While the page is open, notes save through
 * saveCallNoteAction; a server action can't outlive its page, and a beacon can. The database checks
 * the admin session, the name, the length and the request again (hub.admin_save_call_note).
 */
const NO_STORE = { "Cache-Control": "no-store" };
const note = z.object({ request: z.uuid(), author: z.string().trim().min(1).max(200), body: z.string().max(20_000) });

export async function POST(req: Request) {
  if (!isSameOrigin(req)) return NextResponse.json({ code: "forbidden" }, { status: 403, headers: NO_STORE });
  const session = await adminSessionHash();
  if (!session) return NextResponse.json({ code: "signed_out" }, { status: 401, headers: NO_STORE });
  const parsed = note.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ code: "invalid" }, { status: 400, headers: NO_STORE });
  const { request, author, body } = parsed.data;
  try {
    await withApplicant(null, (tx) => tx`select hub.admin_save_call_note(${session}, ${request}, ${author}, ${body})`);
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  } catch (e) {
    const m = (e as Error).message ?? "";
    if (m.includes("not_authorized")) return NextResponse.json({ code: "signed_out" }, { status: 401, headers: NO_STORE });
    if (m.includes("not_found")) return NextResponse.json({ code: "not_found" }, { status: 404, headers: NO_STORE });
    if (m.includes("validation")) return NextResponse.json({ code: "invalid" }, { status: 400, headers: NO_STORE });
    throw e;
  }
}
