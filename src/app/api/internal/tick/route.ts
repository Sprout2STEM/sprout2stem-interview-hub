import { NextResponse } from "next/server";
import { config } from "@/lib/config";
import { safeEqual } from "@/lib/crypto";
import { runTick } from "@/lib/jobs/tick";

/** Scheduler entry point (e.g. Supabase Cron via pg_net, or GitHub Actions). Requires the tick secret. */
export async function POST(request: Request) {
  const secret = config().JOBS_TICK_SECRET;
  const auth = request.headers.get("authorization") ?? "";
  if (!secret || !safeEqual(auth, `Bearer ${secret}`)) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  const report = await runTick();
  return NextResponse.json({ ok: true, report });
}
