"use client";

import { useActionState } from "react";
import type { BookState } from "./actions";
import { SubmitButton } from "@/components/submit-button";
import { Alert } from "@/components/ui";

export interface SlotOption { id: string; day: string; time: string; mode: string; location: string | null }

export function SlotPicker({ slots, action, submitLabel, hidden }: {
  slots: SlotOption[];
  action: (prev: BookState, form: FormData) => Promise<BookState>;
  submitLabel: string;
  hidden?: Record<string, string>;
}) {
  const [state, formAction] = useActionState(action, { error: null } as BookState);
  if (state.ok) return <Alert tone="success" title={state.ok} />;
  const days = [...new Set(slots.map((s) => s.day))];
  return (
    <form action={formAction} className="space-y-5">
      {hidden && Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      {days.map((day) => (
        <fieldset key={day}>
          <legend className="mb-2 font-semibold">{day}</legend>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {slots.filter((s) => s.day === day).map((s) => (
              <label key={s.id} className="cursor-pointer rounded-[var(--radius-control)] border border-line-strong bg-surface px-3 py-2.5 text-center has-[:checked]:border-leaf has-[:checked]:bg-leaf-tint has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-offset-1 has-[:focus-visible]:outline-sky">
                <input type="radio" name="slot_id" value={s.id} className="sr-only" required />
                <span className="block font-semibold">{s.time}</span>
                <span className="block text-sm text-ink-3">{s.mode === "online" ? "Online" : s.location ?? "In person"}</span>
              </label>
            ))}
          </div>
        </fieldset>
      ))}
      {state.error && <Alert tone="danger">{state.error}</Alert>}
      <SubmitButton pendingLabel="Booking…">{submitLabel}</SubmitButton>
    </form>
  );
}
