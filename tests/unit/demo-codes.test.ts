// The hosted demonstration may show sign-in codes on screen only while the Hub is in synthetic mode.
import { afterEach, describe, expect, it, vi } from "vitest";

let dataMode = "synthetic";
vi.mock("../../src/lib/public", () => ({ getPublicData: async () => ({ dataMode }) }));

async function check(env: Record<string, string>): Promise<boolean> {
  vi.resetModules();
  for (const [k, v] of Object.entries(env)) process.env[k] = v;
  const { canShowSignInCodes } = await import("../../src/lib/auth/demo");
  return canShowSignInCodes();
}

const saved = { ...process.env };
afterEach(() => {
  process.env = { ...saved };
  dataMode = "synthetic";
});

const production = { APP_ENV: "production", SESSION_PEPPER: "prod-like-session-pepper-0123456789", TOMBSTONE_PEPPER: "prod-like-tombstone-pepper-012345", EMAIL_PROVIDER: "manual", DEV_SHOW_SIGNIN_CODES: "false" };

describe("on-screen sign-in codes", () => {
  it("are shown in the hosted demonstration while the data is synthetic", async () => {
    expect(await check({ ...production, DEMO_SHOW_SIGNIN_CODES: "true" })).toBe(true);
  });

  it("stop as soon as the data mode is real", async () => {
    dataMode = "real";
    expect(await check({ ...production, DEMO_SHOW_SIGNIN_CODES: "true" })).toBe(false);
  });

  it("are never shown in production without the demonstration flag, or with a real email provider", async () => {
    expect(await check({ ...production, DEMO_SHOW_SIGNIN_CODES: "false" })).toBe(false);
    expect(await check({ ...production, DEMO_SHOW_SIGNIN_CODES: "true", EMAIL_PROVIDER: "resend", RESEND_API_KEY: "re_test_placeholder" })).toBe(false);
  });

  it("ignore the development flag outside development", async () => {
    expect(await check({ ...production, DEV_SHOW_SIGNIN_CODES: "true", DEMO_SHOW_SIGNIN_CODES: "false" })).toBe(false);
  });
});
