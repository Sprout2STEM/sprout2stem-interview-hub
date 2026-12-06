import "server-only";
import { canShowDevCodes, config } from "@/lib/config";
import { getPublicData } from "@/lib/public";

export const DEMO_EMAIL_DOMAIN = "@demo.sprout2stem.test";

/**
 * Whether a verification code may be shown on screen instead of emailed.
 * - Local development: APP_ENV=development, EMAIL_PROVIDER=manual, DEV_SHOW_SIGNIN_CODES=true.
 * - Hosted demonstration: APP_ENV=production, DEMO_SHOW_SIGNIN_CODES=true, the database is in
 *   synthetic-data mode, AND the address is one of the invented demo addresses
 *   (@demo.sprout2stem.test), which no real person can receive mail at. Real addresses always get
 *   their code by email, so nobody can use the demo screen to get into a real person's account.
 */
export async function canShowSignInCodes(email: string): Promise<boolean> {
  if (canShowDevCodes()) return true;
  const c = config();
  if (c.APP_ENV !== "production" || !c.DEMO_SHOW_SIGNIN_CODES) return false;
  if (!email.trim().toLowerCase().endsWith(DEMO_EMAIL_DOMAIN)) return false;
  try {
    return (await getPublicData()).dataMode === "synthetic";
  } catch {
    return false; // fail closed if the mode can't be read
  }
}
