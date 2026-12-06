import "server-only";
import { randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const scrypt = promisify(scryptCb) as (password: string, salt: Buffer, keylen: number, options: { N: number; r: number; p: number; maxmem: number }) => Promise<Buffer>;

// OWASP's minimum recommendation for scrypt: N=2^17, r=8, p=1 (about 128 MiB per hash).
const PARAMS = { N: 2 ** 17, r: 8, p: 1, maxmem: 256 * 1024 * 1024 };
const KEYLEN = 32;

/** Stored as scrypt$N$r$p$salt$hash (base64url). The password itself is never stored. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scrypt(password.normalize("NFKC"), salt, KEYLEN, PARAMS);
  return `scrypt$${PARAMS.N}$${PARAMS.r}$${PARAMS.p}$${salt.toString("base64url")}$${hash.toString("base64url")}`;
}

// Compared against when the account doesn't exist, so the response time doesn't reveal which emails
// have accounts.
let dummy: Promise<string> | undefined;

export async function verifyPassword(stored: string | null | undefined, password: string): Promise<boolean> {
  const target = stored ?? (await (dummy ??= hashPassword("not-a-real-password-placeholder")));
  const parts = target.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [, n, r, p, saltB64, hashB64] = parts;
  const expected = Buffer.from(hashB64!, "base64url");
  const actual = await scrypt(password.normalize("NFKC"), Buffer.from(saltB64!, "base64url"), expected.length, {
    N: Number(n), r: Number(r), p: Number(p), maxmem: PARAMS.maxmem,
  });
  return stored != null && actual.length === expected.length && timingSafeEqual(actual, expected);
}

/** Returns a message explaining what's wrong, or null when the password is acceptable. */
export function passwordProblem(password: string, email: string): string | null {
  if (password.length < 8) return "Use at least 8 characters.";
  if (password.length > 200) return "Use 200 characters or fewer.";
  if (password.trim().toLowerCase() === email.trim().toLowerCase()) return "Don't use your email address as your password.";
  if (/^(.)\1+$/.test(password)) return "Use more than one repeated character.";
  if (["password", "12345678", "123456789", "qwertyui", "sprout2stem"].includes(password.toLowerCase())) return "That password is too easy to guess.";
  return null;
}
