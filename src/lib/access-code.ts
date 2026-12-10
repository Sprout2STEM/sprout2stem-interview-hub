// Application access codes ("application passwords"). An admin generates one for one department's
// application and gives it to one applicant. Only a hash is stored; the code itself is shown once.
import { createHash, randomInt } from "node:crypto";

/** Letters and digits that can't be mistaken for each other: no I, L, O, 0 or 1. */
export const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const CODE_LENGTH = 12; // 31^12 ≈ 2^59 possible codes
/** Holds the hash of a checked code (never the code) while the applicant signs in or creates an account. */
export const INVITE_COOKIE = "s2s_application_code";

export function formatAccessCode(raw: string): string {
  return raw.match(/.{1,4}/g)!.join("-");
}

export function generateAccessCode(): string {
  let s = "";
  for (let i = 0; i < CODE_LENGTH; i++) s += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return formatAccessCode(s);
}

/** Accepts a code however it's typed (any case, with or without dashes or spaces). Null if it can't be one. */
export function normalizeAccessCode(input: string): string | null {
  const s = input.toUpperCase().replace(/[\s\-_.]/g, "");
  if (s.length !== CODE_LENGTH || [...s].some((c) => !CODE_ALPHABET.includes(c))) return null;
  return formatAccessCode(s);
}

export function accessCodeHash(code: string): string {
  return createHash("sha256").update(`invite:${code}`).digest("hex");
}
