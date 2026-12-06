// With a real email provider, the Hub must never send to addresses that can't receive mail, such as the
// hosted demonstration's invented @demo.sprout2stem.test accounts: that would only produce bounces in
// the organization's Gmail and use up its daily sending limit.
import { afterEach, describe, expect, it, vi } from "vitest";
import { isReservedAddress } from "../../src/lib/email/provider";

const saved = { ...process.env };
afterEach(() => {
  process.env = { ...saved };
});

async function freshSendEmail(env: Record<string, string>) {
  vi.resetModules();
  for (const [k, v] of Object.entries(env)) process.env[k] = v;
  return (await import("../../src/lib/email/provider")).sendEmail;
}

// Port 9 on 127.0.0.1 is never a mail server, so an attempt to send would fail, never be "skipped".
const smtp = { EMAIL_PROVIDER: "smtp", SMTP_HOST: "127.0.0.1", SMTP_PORT: "9", SMTP_SECURE: "false", SMTP_USER: "x", SMTP_PASSWORD: "y" };

describe("reserved test addresses", () => {
  it("recognizes the reserved test and documentation domains", () => {
    for (const a of [
      "casey@demo.sprout2stem.test",
      "Someone@Example.ORG",
      "team@example.org",
      "x@example.com",
      "x@mail.example.net",
      "recruitment@example.invalid",
      "a@b.example",
      "a@localhost",
      "a@demo.sprout2stem.test.",
    ]) {
      expect(isReservedAddress(a), a).toBe(true);
    }
  });

  it("does not block real addresses, including look-alikes", () => {
    for (const a of ["someone@gmail.com", "club.team@outlook.com", "a@example.org.evil.com", "a@myexample.com", "a@test.com", "a@school.edu"]) {
      expect(isReservedAddress(a), a).toBe(false);
    }
  });

  it("are skipped without contacting the mail server when a real provider is on", async () => {
    const sendEmail = await freshSendEmail(smtp);
    const res = await sendEmail({ to: "blake@demo.sprout2stem.test", subject: "s", text: "t", idempotencyKey: "k-1" });
    expect(res.status).toBe("skipped");
  });

  it("still wait in the manual outbox when email is manual", async () => {
    const sendEmail = await freshSendEmail({ EMAIL_PROVIDER: "manual" });
    const res = await sendEmail({ to: "team@example.org", subject: "s", text: "t", idempotencyKey: "k-2" });
    expect(res.status).toBe("manual");
  });
});
