import "server-only";
import { createHmac } from "node:crypto";
import { config } from "@/lib/config";

/**
 * The secret part of a call's invite link (/call/<callId>/<key>). It is derived from the call id
 * under SESSION_PEPPER, so the team can show the link again at any time and nobody can make one up.
 * The database keeps only inviteHash(key) and checks it.
 */
export function inviteKey(callId: string): string {
  return createHmac("sha256", config().SESSION_PEPPER).update(`call-invite:${callId}`).digest("base64url");
}

export function inviteHash(key: string): string {
  return createHmac("sha256", config().SESSION_PEPPER).update(`call-invite-hash:${key}`).digest("hex");
}

/** Each person's random call secret is stored only as this hash. */
export function personSecretHash(secret: string): string {
  return createHmac("sha256", config().SESSION_PEPPER).update(`call-person:${secret}`).digest("hex");
}

export function inviteUrl(callId: string): string {
  return new URL(`/call/${callId}/${inviteKey(callId)}`, config().APP_BASE_URL).toString();
}
