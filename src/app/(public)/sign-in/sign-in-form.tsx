"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { Alert, Checkbox, Field, Input } from "@/components/ui";
import { signInAction, type SignInState } from "./actions";

const initial: SignInState = { step: "email", email: "", error: null };

export function SignInForm({ next }: { next: string }) {
  const [state, action] = useActionState(signInAction, initial);

  if (state.step === "email") {
    return (
      <form action={action} className="space-y-5" noValidate>
        <input type="hidden" name="intent" value="request" />
        <Field label="Email address" htmlFor="email" error={state.error}>
          <Input id="email" name="email" type="email" autoComplete="email" inputMode="email" required defaultValue={state.email}
            aria-invalid={!!state.error} aria-describedby={state.error ? "email-error" : undefined} />
        </Field>
        <SubmitButton pendingLabel="Sending code…">Send me a code</SubmitButton>
      </form>
    );
  }

  return (
    <form action={action} className="space-y-5">
      <input type="hidden" name="intent" value="verify" />
      <input type="hidden" name="email" value={state.email} />
      <input type="hidden" name="next" value={next} />
      {state.notice && <Alert tone="info">{state.notice}</Alert>}
      {state.devCode && (
        <Alert tone="warning" title="Demonstration sign-in code">
          This is a demonstration with invented data and it doesn&apos;t send email, so the code is shown here: <strong className="tracking-widest">{state.devCode}</strong>
        </Alert>
      )}
      <Field label="6-digit code" htmlFor="code" hint={`Sent to ${state.email}`} error={state.error}>
        <Input id="code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]*" maxLength={7} required autoFocus
          className="max-w-48 text-lg tracking-[0.3em]" aria-invalid={!!state.error} aria-describedby={state.error ? "code-error" : undefined} />
      </Field>
      <Checkbox name="remember" label="Remember this device for 14 days" hint="Leave unchecked on shared or school computers." />
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton pendingLabel="Checking…">Sign in</SubmitButton>
        <a href={`/sign-in${next ? `?next=${encodeURIComponent(next)}` : ""}`} className="text-sm">Use a different email</a>
      </div>
    </form>
  );
}
