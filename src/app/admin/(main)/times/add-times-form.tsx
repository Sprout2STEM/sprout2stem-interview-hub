"use client";

import { useActionState } from "react";
import { addTimesAction, type AddTimesState } from "./actions";
import { SubmitButton } from "@/components/submit-button";
import { Alert, Field, Input, Select } from "@/components/ui";

/** "Mon Dec 15, 4:00–6:00 PM, 30 minutes" adds 4:00, 4:30, 5:00 and 5:30. */
export function AddTimesForm({ defaultDate, zone }: { defaultDate: string; zone: string }) {
  const [state, action] = useActionState(addTimesAction, { error: null } as AddTimesState);
  return (
    <form action={action} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-4">
        <Field label="Day" htmlFor="date">
          <Input id="date" name="date" type="date" defaultValue={defaultDate} required />
        </Field>
        <Field label="From" htmlFor="from">
          <Input id="from" name="from" type="time" step={900} defaultValue="16:00" required />
        </Field>
        <Field label="To" htmlFor="to">
          <Input id="to" name="to" type="time" step={900} defaultValue="18:00" required />
        </Field>
        <Field label="Each interview" htmlFor="minutes">
          <Select id="minutes" name="minutes" defaultValue="30">
            {[15, 20, 30, 45, 60].map((m) => <option key={m} value={m}>{m} minutes</option>)}
          </Select>
        </Field>
      </div>
      <p className="text-sm text-ink-3">Times are in {zone}. Overlapping or past times are skipped.</p>
      {state.error && <Alert tone="danger">{state.error}</Alert>}
      {state.done && <Alert tone="success">{state.done}</Alert>}
      <SubmitButton pendingLabel="Adding…">Add times</SubmitButton>
    </form>
  );
}
