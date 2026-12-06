"use client";

import { startTransition, useActionState, useEffect, useRef, type FormEvent, type ReactNode } from "react";
import { SubmitButton } from "./submit-button";
import { Alert } from "./ui";

export interface FormState {
  error: string | null;
  ok?: string | null;
}

/**
 * A small wrapper for staff forms backed by a server action that returns { error, ok }.
 * Shows the result inline. React resets a form after its action runs, which would wipe what
 * someone typed whenever the server returns an error, so submissions go through a transition
 * and the form is cleared only after a success. Without JavaScript the plain form action still works.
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
  const [state, formAction, pending] = useActionState(action, { error: null });
  const ref = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.ok && !state.error) ref.current?.reset();
  }, [state]);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget, (event.nativeEvent as SubmitEvent).submitter);
    startTransition(() => formAction(data));
  }

  return (
    <form ref={ref} action={formAction} onSubmit={onSubmit} className={className}>
      {hidden && Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      {children}
      {state.error && <Alert tone="danger">{state.error}</Alert>}
      {state.ok && <Alert tone="success">{state.ok}</Alert>}
      <SubmitButton variant={variant} pendingLabel={pendingLabel} pending={pending}>{submitLabel}</SubmitButton>
    </form>
  );
}
