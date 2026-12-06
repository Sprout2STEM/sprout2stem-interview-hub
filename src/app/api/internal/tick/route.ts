import { NextResponse } from "next/server";
import { config } from "@/lib/config";
import { runTick } from "@/lib/jobs/tick";
import { tickAuthorized } from "@/lib/jobs/tick-auth";

/**
 * Scheduler entry point. Vercel Schedules calls it every 30 minutes (vercel.json, path target, which
 * sends `Bearer $CRON_SECRET`); manual runs and other schedulers use `Bearer $JOBS_TICK_SECRET`.
 */
export async function POST(request: Request) {
  const c = config();
  if (!tickAuthorized(request.headers.get("authorization"), [c.JOBS_TICK_SECRET, c.CRON_SECRET])) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  const report = await runTick();
  return NextResponse.json({ ok: true, report });
}
