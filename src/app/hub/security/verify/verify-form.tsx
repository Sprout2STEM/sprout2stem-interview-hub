"use client";

import { useActionState } from "react";
import { verifyTotpAction, type TotpState } from "../actions";
import { SubmitButton } from "@/components/submit-button";
import { Field, Input } from "@/components/ui";

export function VerifyTotpForm({ next }: { next: string }) {
  const [state, action] = useActionState(verifyTotpAction, { error: null } as TotpState);
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="next" value={next} />
      <Field label="Code" htmlFor="code" error={state.error}>
        <Input id="code" name="code" autoComplete="one-time-code" maxLength={12} className="max-w-48 text-lg tracking-[0.2em]" autoFocus required />
      </Field>
      <SubmitButton pendingLabel="Checking…">Continue</SubmitButton>
    </form>
  );
}
