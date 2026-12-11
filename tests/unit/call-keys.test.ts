import { describe, expect, it } from "vitest";
import { inviteHash, inviteKey, personSecretHash } from "@/lib/call/keys";

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";

describe("call invite keys", () => {
  it("are stable for a call, different between calls, long and safe in a link", () => {
    expect(inviteKey(A)).toBe(inviteKey(A));
    expect(inviteKey(A)).not.toBe(inviteKey(B));
    expect(inviteKey(A).length).toBeGreaterThanOrEqual(40);
    expect(inviteKey(A)).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it("are stored only as a different hash", () => {
    expect(inviteHash(inviteKey(A))).not.toBe(inviteKey(A));
    expect(inviteHash(inviteKey(A))).toBe(inviteHash(inviteKey(A)));
    expect(personSecretHash("s1")).not.toBe(personSecretHash("s2"));
  });
});
