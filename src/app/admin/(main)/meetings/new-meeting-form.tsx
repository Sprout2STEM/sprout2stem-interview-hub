"use client";

import { useActionState, useEffect, useRef } from "react";
import { createMeetingAction, type NewMeetingState } from "./actions";
import { SubmitButton } from "@/components/submit-button";
import { Alert, Field, Input, Textarea } from "@/components/ui";

/** "New meeting": a name, an optional date and time, an optional agenda. */
export function NewMeetingForm({ zone, origin }: { zone: string; origin: string }) {
  const [state, action] = useActionState(createMeetingAction, { error: null } as NewMeetingState);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.made) form.current?.reset();
  }, [state.made]);
  return (
    <form ref={form} action={action} className="space-y-4">
      <Field label="Name" htmlFor="meeting-name" hint="It becomes part of the link, for example robotics-weekly-k7f3q.">
        <Input id="meeting-name" name="name" required maxLength={80} placeholder="Robotics weekly" autoComplete="off" />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Date (optional)" htmlFor="meeting-date">
          <Input id="meeting-date" name="date" type="date" />
        </Field>
        <Field label={`Time (optional, ${zone})`} htmlFor="meeting-time">
          <Input id="meeting-time" name="time" type="time" step={300} />
        </Field>
      </div>
      <Field label="Agenda (optional)" htmlFor="meeting-agenda" hint="Shown to people when they open the link, and in the email and calendar invite.">
        <Textarea id="meeting-agenda" name="agenda" maxLength={500} rows={3} />
      </Field>
      {state.error && <Alert tone="danger">{state.error}</Alert>}
      {state.made && !state.error && (
        <Alert tone="success" title="Meeting made" moment="celebrate">
          Its link: <span className="font-mono break-all">{`${origin}/m/${state.made}`}</span>. It&apos;s in the list below, with ways to share it.
        </Alert>
      )}
      <SubmitButton pendingLabel="Making the link…">Make the meeting link</SubmitButton>
    </form>
  );
}
