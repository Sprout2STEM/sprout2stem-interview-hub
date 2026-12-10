"use client";

import { useActionState } from "react";
import { checkAccessCode } from "./actions";
import { SubmitButton } from "@/components/submit-button";
import { Alert, Field, FormError, Input, LinkButton } from "@/components/ui";

export function ApplyForm() {
  const [state, action] = useActionState(checkAccessCode, { error: null });
  if (state.department) {
    return (
      <div className="space-y-5">
        <Alert tone="success" title={`This password opens the ${state.department} application.`}>
          Next, create your account, or sign in if you already have one. This device remembers your password for 2 hours.
        </Alert>
        <div className="flex flex-wrap gap-3">
          <LinkButton href="/start">Create my account</LinkButton>
          <LinkButton href="/sign-in?next=/apply/continue" variant="secondary">I already have an account</LinkButton>
        </div>
      </div>
    );
  }
  return (
    <form action={action} className="space-y-5">
      <Field label="Application password" htmlFor="code" hint="12 letters and numbers, like ABCD-EFGH-JKMN. Capitals and dashes don't matter.">
        <Input id="code" name="code" required autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={40}
          className="font-mono tracking-wider" />
      </Field>
      <FormError message={state.error} />
      <SubmitButton pendingLabel="Checking…">Continue</SubmitButton>
    </form>
  );
}
