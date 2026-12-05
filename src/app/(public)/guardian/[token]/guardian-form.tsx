"use client";

import { useActionState } from "react";
import { acknowledgeAction } from "./actions";
import { SubmitButton } from "@/components/submit-button";
import { Alert, Checkbox, Field, Input } from "@/components/ui";

export function GuardianForm({ token, firstName, expires }: { token: string; firstName: string; expires: string }) {
  const [state, action] = useActionState(acknowledgeAction, { error: null as string | null, ok: false });
  if (state.ok) return <Alert tone="success" title="Thank you">Your acknowledgment is recorded. {firstName} can now take part in their interview.</Alert>;
  return (
    <form action={action} className="space-y-5">
      <input type="hidden" name="token" value={token} />
      <Field label="Your full name" htmlFor="name"><Input id="name" name="name" autoComplete="name" required /></Field>
      <Checkbox name="confirm" required label={`I've read how the interview works and how ${firstName}'s information is handled.`}
        hint="This is an acknowledgment, not a legal consent form. It does not give you access to the application." />
      {state.error && <Alert tone="danger">{state.error}</Alert>}
      <SubmitButton>Acknowledge</SubmitButton>
      <p className="text-sm text-ink-3">This link expires on {expires}.</p>
    </form>
  );
}
