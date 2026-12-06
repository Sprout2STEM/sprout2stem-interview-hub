"use client";

import Link from "next/link";
import { useActionState } from "react";
import { signUpAction, type SignUpState } from "./actions";
import { CodeStep } from "@/components/code-step";
import { SubmitButton } from "@/components/submit-button";
import { Alert, Field, Input } from "@/components/ui";

const initial: SignUpState = { step: "details", email: "", error: null };

export function SignUpForm({ next }: { next: string }) {
  const [state, action] = useActionState(signUpAction, initial);
  const e = state.fieldErrors ?? {};

  if (state.step === "code") {
    return <CodeStep action={action} email={state.email} expiresAt={state.expiresAt} devCode={state.devCode} notice={state.notice}
      error={state.error} submitLabel="Create my account" hidden={{ next }} />;
  }

  return (
    <form action={action} className="space-y-5" noValidate>
      <input type="hidden" name="intent" value="details" />
      {state.error && <Alert tone="danger">{state.error}</Alert>}
      <Field label="Email address" htmlFor="email" error={e.email}>
        <Input id="email" name="email" type="email" autoComplete="email" inputMode="email" required defaultValue={state.email}
          aria-invalid={!!e.email || undefined} aria-describedby={e.email ? "email-error" : undefined} />
      </Field>
      <Field label="Password" htmlFor="password" hint="At least 8 characters. A short sentence is easy to remember." error={e.password}>
        <Input id="password" name="password" type="password" autoComplete="new-password" required
          aria-invalid={!!e.password || undefined} aria-describedby={e.password ? "password-error" : "password-hint"} />
      </Field>
      <Field label="Confirm password" htmlFor="confirm" error={e.confirm}>
        <Input id="confirm" name="confirm" type="password" autoComplete="new-password" required
          aria-invalid={!!e.confirm || undefined} aria-describedby={e.confirm ? "confirm-error" : undefined} />
      </Field>
      <SubmitButton pendingLabel="Sending code…">Continue</SubmitButton>
      <p className="text-ink-2">Already have an account? <Link href="/sign-in">Sign in</Link></p>
    </form>
  );
}
