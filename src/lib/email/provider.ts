import "server-only";
import { createHash } from "node:crypto";
import nodemailer from "nodemailer";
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

export interface SmtpSettings {
  host: string;
  port: number;
  secure: boolean;
  user?: string;
  password?: string;
  from: string;
  replyTo?: string;
  /** Tests only: talk to a plain local server without STARTTLS. */
  ignoreTLS?: boolean;
}

/**
 * Sends one email through the configured provider.
 * - manual: nothing is sent; the message waits in the Hub's email outbox for a person to send.
 * - resend: Resend's REST API with an Idempotency-Key header, so a retried job cannot send twice.
 * - smtp: the organization's own mail account (Gmail with an app password).
 * An email is only reported as sent when the provider accepts it and returns a message id.
 */
export async function sendEmail(email: OutgoingEmail): Promise<SendResult> {
  const c = config();
  if (c.EMAIL_PROVIDER === "manual") return { status: "manual" };
  if (c.EMAIL_PROVIDER === "smtp") {
    return sendViaSmtp(
      { host: c.SMTP_HOST, port: c.SMTP_PORT, secure: c.SMTP_SECURE, user: c.SMTP_USER, password: c.SMTP_PASSWORD, from: c.EMAIL_FROM, replyTo: c.EMAIL_REPLY_TO || undefined },
      email,
    );
  }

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

const transports = new Map<string, ReturnType<typeof nodemailer.createTransport>>();

function transportFor(s: SmtpSettings) {
  const key = `${s.host}:${s.port}:${s.user ?? ""}`;
  let t = transports.get(key);
  if (!t) {
    t = nodemailer.createTransport({
      host: s.host,
      port: s.port,
      secure: s.secure,
      requireTLS: !s.secure && !s.ignoreTLS,
      ignoreTLS: s.ignoreTLS ?? false,
      auth: s.user && s.password ? { user: s.user, pass: s.password } : undefined,
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
    });
    transports.set(key, t);
  }
  return t;
}

/** The Message-ID is derived from the idempotency key, so a copy that somehow went out twice is the same message. */
export function messageIdFor(idempotencyKey: string, from: string): string {
  const domain = from.match(/@([A-Za-z0-9.-]+)/)?.[1] ?? "sprout2stem.invalid";
  return `<hub-${createHash("sha256").update(idempotencyKey).digest("hex").slice(0, 32)}@${domain}>`;
}

/**
 * SMTP has no idempotency key, so a failure is retried only when the server certainly did not take
 * the message: it couldn't be reached, or it answered with a temporary 4xx before the message was
 * sent. Anything else, including a connection that drops while the message is being sent, is marked
 * failed for a person to check, so nobody receives the same email twice.
 */
export async function sendViaSmtp(s: SmtpSettings, email: OutgoingEmail): Promise<SendResult> {
  try {
    const info = await transportFor(s).sendMail({
      from: s.from,
      to: email.to,
      subject: email.subject,
      text: email.text,
      replyTo: s.replyTo,
      messageId: messageIdFor(email.idempotencyKey, s.from),
    });
    if (info.accepted.length > 0 && info.rejected.length === 0) {
      return { status: "sent", provider: "smtp", providerMessageId: info.messageId };
    }
    return { status: "failed", error: `SMTP server rejected ${email.to}`.slice(0, 500), retryable: false };
  } catch (err) {
    const e = err as Error & { code?: string; responseCode?: number; command?: string };
    // nodemailer reports "Connection closed unexpectedly" the same way at every stage, so only
    // errors that can't happen after the message started are treated as safe to retry.
    const neverConnected = /^(connect|getaddrinfo) /.test(e.message) || e.code === "EDNS"
      || (e.code === "ETIMEDOUT" && /Connection timeout|Greeting never received/i.test(e.message));
    const beforeHandover = neverConnected || e.code === "ETLS"
      || (e.code === "EENVELOPE" && !!e.responseCode && e.responseCode >= 400 && e.responseCode < 500);
    const detail = e.responseCode ? ` (${e.responseCode})` : "";
    return { status: "failed", error: `SMTP ${e.code ?? "error"}${detail}: ${e.message}`.slice(0, 500), retryable: beforeHandover };
  }
}
