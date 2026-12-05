import "server-only";
import { createCipheriv, createDecipheriv, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { config } from "@/lib/config";

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function sixDigitCode(): string {
  return randomInt(0, 1_000_000).toString().padStart(6, "0");
}

export function hmac(pepper: string, value: string): string {
  return createHmac("sha256", pepper).update(value).digest("hex");
}

export function hashSessionToken(token: string): string {
  return hmac(config().SESSION_PEPPER, `session:${token}`);
}

export function hashCode(email: string, code: string): string {
  return hmac(config().SESSION_PEPPER, `code:${email}:${code}`);
}

export function hashGuardianToken(token: string): string {
  return hmac(config().SESSION_PEPPER, `guardian:${token}`);
}

export function hashGuardianEmail(email: string): string {
  return hmac(config().SESSION_PEPPER, `guardian-email:${email.trim().toLowerCase()}`);
}

export function tombstoneHash(userId: string): string {
  return hmac(config().TOMBSTONE_PEPPER, `subject:${userId}`);
}

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

function fieldKey(): Buffer {
  const key = Buffer.from(config().FIELD_ENCRYPTION_KEY, "base64");
  if (key.length !== 32) throw new Error("FIELD_ENCRYPTION_KEY must be 32 bytes, base64-encoded.");
  return key;
}

/** AES-256-GCM field encryption for especially sensitive values (guardian contact, accommodations, meeting links). */
export function encryptField(plaintext: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", fieldKey(), iv);
  const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return `v1.${iv.toString("base64url")}.${ct.toString("base64url")}.${cipher.getAuthTag().toString("base64url")}`;
}

export function decryptField(value: string | null | undefined): string | null {
  if (!value) return null;
  const [v, iv, ct, tag] = value.split(".");
  if (v !== "v1" || !iv || !ct || !tag) return null;
  const decipher = createDecipheriv("aes-256-gcm", fieldKey(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(ct, "base64url")), decipher.final()]).toString("utf8");
}
