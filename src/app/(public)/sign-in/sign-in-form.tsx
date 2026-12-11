"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { signInAction, type SignInState } from "./actions";
import { CodeStep } from "@/components/code-step";
import { SubmitButton } from "@/components/submit-button";
import { Alert, Checkbox, Field, Input } from "@/components/ui";

const initial: SignInState = { step: "password", email: "", error: null };

export function SignInForm({ next, notice }: { next: string; notice?: string }) {
  const [state, action] = useActionState(signInAction, initial);
  // Lets people check what's in the box, e.g. an old password the browser filled in by itself.
  const [showPassword, setShowPassword] = useState(false);

  if (state.step === "code") {
    return (
      <CodeStep action={action} email={state.email} expiresAt={state.expiresAt} devCode={state.devCode} notice={state.notice}
        error={state.error} submitLabel="Sign in" hidden={{ next }}
        extra={<Checkbox name="remember" label="Remember this device for 14 days" hint="Leave unchecked on shared or school computers." />} />
    );
  }

  return (
    <form action={action} className="space-y-5" noValidate>
      <input type="hidden" name="intent" value="password" />
      {notice && <Alert tone="success">{notice}</Alert>}
      {state.error && <Alert tone="danger">{state.error}</Alert>}
      <Field label="Email address" htmlFor="email">
        <Input id="email" name="email" type="email" autoComplete="email" inputMode="email" required defaultValue={state.email} />
      </Field>
      <Field label="Password" htmlFor="password">
        <Input id="password" name="password" type={showPassword ? "text" : "password"} autoComplete="current-password" required
          autoCapitalize="none" autoCorrect="off" spellCheck={false} />
      </Field>
      <Checkbox label="Show password" checked={showPassword} onChange={(event) => setShowPassword(event.target.checked)} />
      <div className="flex flex-wrap items-center gap-4">
        <SubmitButton pendingLabel="Checking…">Continue</SubmitButton>
        <Link href="/forgot-password" className="text-sm">Forgot your password?</Link>
      </div>
      <p className="text-ink-2">New here? <Link href="/start">Create an account</Link></p>
    </form>
  );
}
