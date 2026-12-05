import "server-only";
import { config } from "@/lib/config";

export interface OutgoingEmail {
  to: string;
  subject: string;
  text: string;
  idempotencyKey: string;
}

export type SendResult =
  | { status: "sent"; provider: string; providerMessageId: string }
  | { status: "manual" }
  | { status: "failed"; error: string; retryable: boolean };

/**
 * Sends one email through the configured provider.
 * - manual: nothing is sent; the message waits in the Hub's email outbox for a person to send.
 * - resend: Resend's REST API with an Idempotency-Key header, so a retried job cannot send twice.
 * An email is only reported as sent when the provider returns a message id.
 */
export async function sendEmail(email: OutgoingEmail): Promise<SendResult> {
  const c = config();
  if (c.EMAIL_PROVIDER === "manual") return { status: "manual" };

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${c.RESEND_API_KEY}`,
        "Content-Type": "application/json",
        "Idempotency-Key": email.idempotencyKey.slice(0, 256),
      },
      body: JSON.stringify({
        from: c.EMAIL_FROM,
        to: [email.to],
        subject: email.subject,
        text: email.text,
        ...(c.EMAIL_REPLY_TO ? { reply_to: c.EMAIL_REPLY_TO } : {}),
      }),
      signal: AbortSignal.timeout(10_000),
    });
    const body = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
    if (res.ok && body.id) return { status: "sent", provider: "resend", providerMessageId: body.id };
    return {
      status: "failed",
      error: `Resend ${res.status}: ${body.message ?? "no message id returned"}`.slice(0, 500),
      retryable: res.status === 429 || res.status >= 500,
    };
  } catch (err) {
    return { status: "failed", error: `Network error: ${(err as Error).message}`.slice(0, 500), retryable: true };
  }
}
