// The hosted demonstration may show codes on screen only for invented demo addresses, and only while
// the Hub is in synthetic mode. Real addresses always get their code by email.
import { afterEach, describe, expect, it, vi } from "vitest";

let dataMode = "synthetic";
vi.mock("../../src/lib/public", () => ({ getPublicData: async () => ({ dataMode }) }));

async function check(env: Record<string, string>, email = "casey@demo.sprout2stem.test"): Promise<boolean> {
  vi.resetModules();
  for (const [k, v] of Object.entries(env)) process.env[k] = v;
  const { canShowSignInCodes } = await import("../../src/lib/auth/demo");
  return canShowSignInCodes(email);
}

const saved = { ...process.env };
afterEach(() => {
  process.env = { ...saved };
  dataMode = "synthetic";
});

const production = { APP_ENV: "production", SESSION_PEPPER: "prod-like-session-pepper-0123456789", TOMBSTONE_PEPPER: "prod-like-tombstone-pepper-012345", EMAIL_PROVIDER: "manual", DEV_SHOW_SIGNIN_CODES: "false" };

describe("on-screen verification codes", () => {
  it("are shown in the hosted demonstration for invented demo addresses while the data is synthetic", async () => {
    expect(await check({ ...production, DEMO_SHOW_SIGNIN_CODES: "true" })).toBe(true);
    expect(await check({ ...production, DEMO_SHOW_SIGNIN_CODES: "true", EMAIL_PROVIDER: "smtp", SMTP_USER: "x", SMTP_PASSWORD: "y" })).toBe(true);
  });

  it("are never shown for a real email address, even in the demonstration", async () => {
    expect(await check({ ...production, DEMO_SHOW_SIGNIN_CODES: "true" }, "someone@gmail.com")).toBe(false);
    expect(await check({ ...production, DEMO_SHOW_SIGNIN_CODES: "true" }, "x@demo.sprout2stem.test.evil.com")).toBe(false);
  });

  it("stop as soon as the data mode is real", async () => {
    dataMode = "real";
    expect(await check({ ...production, DEMO_SHOW_SIGNIN_CODES: "true" })).toBe(false);
  });

  it("are never shown in production without the demonstration flag, and ignore the development flag", async () => {
    expect(await check({ ...production, DEMO_SHOW_SIGNIN_CODES: "false" })).toBe(false);
    expect(await check({ ...production, DEV_SHOW_SIGNIN_CODES: "true", DEMO_SHOW_SIGNIN_CODES: "false" })).toBe(false);
  });
});
