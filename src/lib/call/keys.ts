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

/**
 * The team link (/call/<callId>/team/<key>) that an admin sends to other team members. One per call
 * version: making a new link bumps the version, so the old key no longer matches the stored hash.
 */
export function teamInviteKey(callId: string, version: number): string {
  return createHmac("sha256", config().SESSION_PEPPER).update(`call-team:${callId}:${version}`).digest("base64url");
}

export function teamInviteHash(key: string): string {
  return createHmac("sha256", config().SESSION_PEPPER).update(`call-team-hash:${key}`).digest("hex");
}

export function teamInviteUrl(callId: string, version: number): string {
  return new URL(`/call/${callId}/team/${teamInviteKey(callId, version)}`, config().APP_BASE_URL).toString();
}
