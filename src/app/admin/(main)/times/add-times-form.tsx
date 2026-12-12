"use client";

import { useActionState, useTransition, type FormEvent } from "react";
import { addTimesAction, type AddTimesState } from "./actions";
import { SubmitButton } from "@/components/submit-button";
import { Alert, Field, Input, Select } from "@/components/ui";
import { friendlyAction } from "@/lib/forms/friendly-action";

const addTimes = friendlyAction(addTimesAction);

/** "Mon Dec 15, 4:00–6:00 PM, 30 minutes" adds 4:00, 4:30, 5:00 and 5:30. */
export function AddTimesForm({ defaultDate, zone }: { defaultDate: string; zone: string }) {
  const [state, action, isPending] = useActionState(addTimes, { error: null } as AddTimesState);
  const [transitionPending, startTransition] = useTransition();
  // Submitting this way (not through the form's action) keeps the day and times on screen afterwards,
  // so the message below always matches what's shown.
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    startTransition(() => action(fd));
  };
  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-4">
        <Field label="Day" htmlFor="date">
          <Input id="date" name="date" type="date" defaultValue={defaultDate} required />
        </Field>
        <Field label="From" htmlFor="from">
          <Input id="from" name="from" type="time" defaultValue="16:00" required />
        </Field>
        <Field label="To" htmlFor="to">
          <Input id="to" name="to" type="time" defaultValue="18:00" required />
        </Field>
        <Field label="Each interview" htmlFor="minutes">
          <Select id="minutes" name="minutes" defaultValue="30">
            {[15, 20, 30, 45, 60].map((m) => <option key={m} value={m}>{m} minutes</option>)}
          </Select>
        </Field>
      </div>
      <p className="text-sm text-ink-3">Times are in {zone}. Times that have already passed, or overlap ones you&apos;ve added, are skipped.</p>
      {state.error && <Alert tone="danger">{state.error}</Alert>}
      {state.done && !state.error && <Alert tone="success">{state.done}</Alert>}
      <SubmitButton pending={isPending || transitionPending} pendingLabel="Adding…">Add times</SubmitButton>
    </form>
  );
}
