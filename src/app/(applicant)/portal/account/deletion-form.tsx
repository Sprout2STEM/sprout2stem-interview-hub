"use client";

import { useActionState } from "react";
import { deletionAction, type DeletionState } from "./actions";
import { SubmitButton } from "@/components/submit-button";
import { Alert, Field, Input, Textarea } from "@/components/ui";

export function DeletionForm() {
  const [state, action] = useActionState(deletionAction, { step: "start", error: null } as DeletionState);
  if (state.step === "done") {
    return <Alert tone="success" title="Request received">Your application has been withdrawn. We&apos;ll delete your data within 30 days and email you when it&apos;s done.</Alert>;
  }
  if (state.step === "code") {
    return (
      <form action={action} className="space-y-4">
        <input type="hidden" name="intent" value="confirm" />
        {state.devCode && <Alert tone="warning" title="Demonstration code">This demonstration doesn&apos;t send email. Your code is <strong>{state.devCode}</strong>.</Alert>}
        <Field label="Confirmation code" htmlFor="del-code" hint="We sent a 6-digit code to your email." error={state.error}>
          <Input id="del-code" name="code" inputMode="numeric" maxLength={7} className="max-w-40 tracking-[0.3em]" required />
        </Field>
        <Field label="Anything you'd like us to know?" htmlFor="del-note" optional>
          <Textarea id="del-note" name="note" className="min-h-16" maxLength={1000} />
        </Field>
        <SubmitButton variant="danger">Delete my data</SubmitButton>
      </form>
    );
  }
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="intent" value="send" />
      {state.error && <Alert tone="danger">{state.error}</Alert>}
      <SubmitButton variant="danger">Request deletion</SubmitButton>
    </form>
  );
}
