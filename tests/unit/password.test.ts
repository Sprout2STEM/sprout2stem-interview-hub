import { describe, expect, it } from "vitest";
import { hashPassword, passwordProblem, verifyPassword } from "../../src/lib/auth/password";

describe("passwords", () => {
  it("stores only a salted scrypt hash and accepts only the right password", async () => {
    const stored = await hashPassword("correct horse battery");
    expect(stored).toMatch(/^scrypt\$131072\$8\$1\$[\w-]+\$[\w-]+$/);
    expect(stored).not.toContain("correct horse");
    expect(await verifyPassword(stored, "correct horse battery")).toBe(true);
    expect(await verifyPassword(stored, "Correct horse battery")).toBe(false);
    expect(await hashPassword("correct horse battery")).not.toBe(stored); // a new salt every time
  });

  it("rejects accounts without a password and malformed hashes", async () => {
    expect(await verifyPassword(null, "anything")).toBe(false);
    expect(await verifyPassword("plaintext", "plaintext")).toBe(false);
  });

  it("explains weak passwords", () => {
    expect(passwordProblem("short", "a@b.co")).toMatch(/at least 8/);
    expect(passwordProblem("a@b.co.uk", "a@b.co.uk")).toMatch(/email/);
    expect(passwordProblem("aaaaaaaaaa", "a@b.co")).toMatch(/repeated/);
    expect(passwordProblem("password", "a@b.co")).toMatch(/too easy/);
    expect(passwordProblem("my favourite tree is an oak", "a@b.co")).toBeNull();
  });
});
