import { safeEqual } from "@/lib/crypto";

/**
 * True when the Authorization header carries one of the scheduler secrets: JOBS_TICK_SECRET (manual
 * or external schedulers) or CRON_SECRET (sent by Vercel Schedules to path targets). A secret that
 * isn't set, or is too short to be a real secret, never matches.
 */
export function tickAuthorized(header: string | null, secrets: ReadonlyArray<string | undefined>): boolean {
  const auth = header ?? "";
  let ok = false;
  for (const secret of secrets) {
    if (secret && secret.length >= 16 && safeEqual(auth, `Bearer ${secret}`)) ok = true;
  }
  return ok;
}
