import "server-only";
import { createHmac } from "node:crypto";
import { config } from "@/lib/config";

/**
 * The secret part of an applicant's booking page (/book/<requestId>/<key>), derived from the request
 * id under SESSION_PEPPER. The database keeps only bookingHash(key) and checks it.
 */
export function bookingKey(requestId: string): string {
  return createHmac("sha256", config().SESSION_PEPPER).update(`booking:${requestId}`).digest("base64url");
}

export function bookingHash(key: string): string {
  return createHmac("sha256", config().SESSION_PEPPER).update(`booking-hash:${key}`).digest("hex");
}

export function bookingUrl(requestId: string): string {
  return new URL(`/book/${requestId}/${bookingKey(requestId)}`, config().APP_BASE_URL).toString();
}
