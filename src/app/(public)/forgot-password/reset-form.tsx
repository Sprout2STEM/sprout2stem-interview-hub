"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { resetAction, type ResetState } from "./actions";
import { CodeStep } from "@/components/code-step";
import { SubmitButton } from "@/components/submit-button";
import { Alert, Checkbox, Field, Input } from "@/components/ui";

const initial: ResetState = { step: "email", email: "", error: null };

export function ResetForm() {
  const [state, action] = useActionState(resetAction, initial);
  const e = state.fieldErrors ?? {};
  const [showPasswords, setShowPasswords] = useState(false);
  const passwordType = showPasswords ? "text" : "password";

  if (state.step === "code") {
    return <CodeStep action={action} email={state.email} expiresAt={state.expiresAt} devCode={state.devCode} notice={state.notice} error={state.error} submitLabel="Continue" />;
  }
  if (state.step === "password") {
    return (
      <form action={action} className="space-y-5" noValidate>
        <input type="hidden" name="intent" value="password" />
        <Alert tone="success">Code accepted. Choose a new password for {state.email}.</Alert>
        <Field label="New password" htmlFor="password" hint="At least 8 characters." error={e.password}>
          <Input id="password" name="password" type={passwordType} autoComplete="new-password" required autoFocus
            autoCapitalize="none" autoCorrect="off" spellCheck={false}
            aria-invalid={!!e.password || undefined} aria-describedby={e.password ? "password-error" : "password-hint"} />
        </Field>
        <Field label="Confirm new password" htmlFor="confirm" error={e.confirm}>
          <Input id="confirm" name="confirm" type={passwordType} autoComplete="new-password" required
            autoCapitalize="none" autoCorrect="off" spellCheck={false}
            aria-invalid={!!e.confirm || undefined} aria-describedby={e.confirm ? "confirm-error" : undefined} />
        </Field>
        <Checkbox label="Show passwords" checked={showPasswords} onChange={(event) => setShowPasswords(event.target.checked)} />
        <SubmitButton pendingLabel="Saving…">Save new password</SubmitButton>
      </form>
    );
  }
  return (
    <form action={action} className="space-y-5" noValidate>
      <input type="hidden" name="intent" value="email" />
      {state.error && <Alert tone="danger">{state.error}</Alert>}
      <Field label="Email address" htmlFor="email">
        <Input id="email" name="email" type="email" autoComplete="email" inputMode="email" required defaultValue={state.email} />
      </Field>
      <SubmitButton pendingLabel="Sending code…">Send me a code</SubmitButton>
      <p className="text-ink-2"><Link href="/sign-in">Back to sign in</Link></p>
    </form>
  );
}
