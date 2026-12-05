"use client";

import { useActionState, type ReactNode } from "react";
import { SubmitButton } from "./submit-button";
import { Alert } from "./ui";

export interface FormState {
  error: string | null;
  ok?: string | null;
}

/**
 * A small wrapper for staff forms backed by a server action that returns { error, ok }.
 * Shows the result inline and keeps the form accessible without client-side state.
 */
export function ActionForm({
  action, children, submitLabel, pendingLabel, variant = "primary", className = "space-y-4", hidden,
}: {
  action: (prev: FormState, form: FormData) => Promise<FormState>;
  children?: ReactNode;
  submitLabel: string;
  pendingLabel?: string;
  variant?: "primary" | "secondary" | "danger" | "quiet";
  className?: string;
  hidden?: Record<string, string>;
}) {
  const [state, formAction] = useActionState(action, { error: null });
  return (
    <form action={formAction} className={className}>
      {hidden && Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      {children}
      {state.error && <Alert tone="danger">{state.error}</Alert>}
      {state.ok && <Alert tone="success">{state.ok}</Alert>}
      <SubmitButton variant={variant} pendingLabel={pendingLabel}>{submitLabel}</SubmitButton>
    </form>
  );
}
