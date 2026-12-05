import { NextResponse } from "next/server";
import { z } from "zod";
import { saveAnswer } from "@/lib/applicant/data";
import { getViewer } from "@/lib/auth/viewer";
import { isSameOrigin } from "@/lib/http";

const body = z.object({ applicationId: z.uuid(), questionId: z.uuid(), value: z.unknown() });

/** Autosave endpoint for one application answer. Authorization is re-checked by the database. */
export async function POST(request: Request) {
  if (!isSameOrigin(request)) return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });
  const viewer = await getViewer();
  if (!viewer || viewer.staff) return NextResponse.json({ ok: false, error: "Sign in again to keep saving." }, { status: 401 });
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
  const res = await saveAnswer(viewer.userId, parsed.data.applicationId, parsed.data.questionId, parsed.data.value);
  return NextResponse.json(res, { status: res.ok ? 200 : 422 });
}
