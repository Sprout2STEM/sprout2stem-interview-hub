"use client";

import { useEffect, useState, type ReactNode } from "react";
import { SubmitButton } from "./submit-button";
import { Alert, Field, Input } from "./ui";

/**
 * The "enter the code we emailed you" step shared by sign-in, sign-up and password reset.
 * Shows a live countdown; when the code expires, the verify button gives way to
 * "Resend verification code". The server enforces the expiry either way.
 */
export function CodeStep({
  action, email, expiresAt, devCode, notice, error, submitLabel, extra, hidden,
}: {
  action: (form: FormData) => void;
  email: string;
  expiresAt?: number;
  devCode?: string;
  notice?: string;
  error: string | null;
  submitLabel: string;
  extra?: ReactNode;
  hidden?: Record<string, string>;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const left = Math.max(0, Math.ceil(((expiresAt ?? 0) - now) / 1000));
  const expired = !expiresAt || left === 0;

  return (
    <div className="space-y-5">
      {notice && !expired && <Alert tone="info">{notice}</Alert>}
      {devCode && !expired && (
        <Alert tone="warning" title="Demonstration code">
          This is a demo address that can&apos;t receive email, so the code is shown here: <strong className="tracking-widest">{devCode}</strong>
        </Alert>
      )}
      <form action={action} className="space-y-5">
        <input type="hidden" name="intent" value="verify" />
        {hidden && Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
        <Field label="Verification code" htmlFor="code" hint={`Sent to ${email}`} error={error}>
          <Input id="code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]*" maxLength={7} required autoFocus
            className="max-w-48 text-lg tracking-[0.3em]" aria-invalid={!!error} aria-describedby={error ? "code-error" : "code-timer"} disabled={expired} />
        </Field>
        <p id="code-timer" className="text-sm text-ink-3" aria-live="polite">
          {expired ? "This code has expired." : `Code expires in 0:${String(left).padStart(2, "0")}`}
        </p>
        {extra}
        {!expired && <SubmitButton pendingLabel="Checking…">{submitLabel}</SubmitButton>}
      </form>
      <form action={action}>
        <input type="hidden" name="intent" value="resend" />
        {hidden && Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
        <SubmitButton variant={expired ? "primary" : "quiet"} pendingLabel="Sending…">Resend verification code</SubmitButton>
      </form>
    </div>
  );
}
