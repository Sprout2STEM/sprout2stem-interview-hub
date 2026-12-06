import "server-only";
import { canShowDevCodes, config } from "@/lib/config";
import { getPublicData } from "@/lib/public";

/**
 * Whether a sign-in code may be shown on screen instead of emailed.
 * - Local development: APP_ENV=development, EMAIL_PROVIDER=manual, DEV_SHOW_SIGNIN_CODES=true.
 * - Hosted public demonstration: APP_ENV=production, EMAIL_PROVIDER=manual,
 *   DEMO_SHOW_SIGNIN_CODES=true, AND the database says the Hub is in synthetic-data mode. The moment
 *   the data mode is switched to real (which needs the adult adviser's approval), codes stop showing
 *   and sign-in needs a real email provider.
 */
export async function canShowSignInCodes(): Promise<boolean> {
  if (canShowDevCodes()) return true;
  const c = config();
  if (c.APP_ENV !== "production" || c.EMAIL_PROVIDER !== "manual" || !c.DEMO_SHOW_SIGNIN_CODES) return false;
  try {
    return (await getPublicData()).dataMode === "synthetic";
  } catch {
    return false; // fail closed if the mode can't be read
  }
}
