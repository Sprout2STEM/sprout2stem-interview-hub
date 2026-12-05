"use client";

import Link from "next/link";
import { useActionState } from "react";
import { confirmTotp, type TotpState } from "../actions";
import { SubmitButton } from "@/components/submit-button";
import { Alert, Field, Input } from "@/components/ui";

export function ConfirmTotpForm() {
  const [state, action] = useActionState(confirmTotp, { error: null } as TotpState);
  if (state.recoveryCodes) {
    return (
      <div className="space-y-4">
        <Alert tone="success" title="Two-step sign-in is on">Save these recovery codes somewhere safe. Each works once if you lose your phone. They won&apos;t be shown again.</Alert>
        <ul className="grid max-w-sm grid-cols-2 gap-2 font-semibold tracking-wider">
          {state.recoveryCodes.map((c) => <li key={c} className="rounded border border-line bg-surface px-3 py-1.5">{c}</li>)}
        </ul>
        <Link href="/hub" className="font-semibold">Continue to the hub</Link>
      </div>
    );
  }
  return (
    <form action={action} className="space-y-4">
      <Field label="Authenticator code" htmlFor="code" error={state.error}>
        <Input id="code" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} className="max-w-40 text-lg tracking-[0.3em]" required />
      </Field>
      <SubmitButton>Turn on two-step sign-in</SubmitButton>
    </form>
  );
}
