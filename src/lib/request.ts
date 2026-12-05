import "server-only";
import { headers } from "next/headers";
import { hmac } from "@/lib/crypto";
import { config } from "@/lib/config";

/** A non-reversible key for rate limiting. Raw IP addresses are never stored. */
export async function clientKey(): Promise<string> {
  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "local";
  return hmac(config().SESSION_PEPPER, `client:${ip}`).slice(0, 32);
}

export async function userAgent(): Promise<string | null> {
  return (await headers()).get("user-agent");
}

/** Only allow relative, same-site redirect targets. */
export function safeNext(next: unknown, fallback: string): string {
  if (typeof next !== "string" || !next.startsWith("/") || next.startsWith("//") || next.includes("\\")) return fallback;
  return next;
}
