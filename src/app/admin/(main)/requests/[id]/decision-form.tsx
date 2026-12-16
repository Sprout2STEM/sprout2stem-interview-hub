"use client";

import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { sendDecisionAction, type DecisionState } from "../actions";
import { Alert, Button, Field, Textarea } from "@/components/ui";
import { decisionEmail, type Outcome } from "@/lib/decisions/emails";
import { friendlyAction } from "@/lib/forms/friendly-action";

const send = friendlyAction(sendDecisionAction);

const CHOICES: [Outcome, string, string][] = [
  ["accept", "Accept", "Welcome them to the department."],
  ["waitlist", "Waitlist", "They'll hear right away if a spot opens."],
  ["decline", "Not this time", "Thank them and invite them to apply again."],
];

/** Choose the outcome and an optional note, preview the exact email, then send it. */
export function DecisionForm({ requestId, firstName, department, email, guardianEmail }: {
  requestId: string; firstName: string; department: string; email: string; guardianEmail: string | null;
}) {
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [note, setNote] = useState("");
  const [previewing, setPreviewing] = useState(false);
  const [state, action, isPending] = useActionState(send, { error: null } as DecisionState);
  const [transitionPending, startTransition] = useTransition();
  const pending = isPending || transitionPending;
  const letter = useRef<HTMLElement>(null);
  // If sending didn't work, the letter comes back.
  useEffect(() => {
    if (state.error) letter.current?.classList.remove("letter-fly");
  }, [state]);

  if (previewing && outcome) {
    const preview = decisionEmail({ outcome, firstName, department, note });
    const sendIt = () => {
      // The preview folds into a letter and flies off while it sends (#33; globals.css .letter-fly).
      letter.current?.classList.add("letter-fly");
      const fd = new FormData();
      fd.set("request", requestId);
      fd.set("outcome", outcome);
      fd.set("note", note);
      startTransition(() => action(fd));
    };
    return (
      <div className="space-y-4">
        <section ref={letter} aria-label="Email preview" className="rounded-[var(--radius-panel)] border border-line bg-paper p-5">
          <p className="text-[0.95rem] text-ink-3">
            To {email}
            {guardianEmail && <>, with a copy to their guardian ({guardianEmail})</>}
          </p>
          <p className="mt-1 font-bold">{preview.subject}</p>
          <p className="mt-3 whitespace-pre-wrap text-ink-2">{preview.text}</p>
        </section>
        {state.error && <Alert tone="danger">{state.error}</Alert>}
        <div className="flex flex-wrap gap-3">
          <Button type="button" onClick={sendIt} disabled={pending}>{pending ? "Sending…" : "Send decision"}</Button>
          <Button type="button" variant="secondary" onClick={() => setPreviewing(false)} disabled={pending}>Edit</Button>
        </div>
        <p className="text-[0.95rem] text-ink-3">Sending is final. The request is marked handled and its scorecards lock.</p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <fieldset>
        <legend className="font-semibold">Outcome</legend>
        <div className="mt-3 grid gap-2 sm:grid-cols-3">
          {CHOICES.map(([value, label, hint]) => (
            <label key={value}
              className="flex cursor-pointer items-start gap-3 rounded-[var(--radius-control)] border border-line-mid bg-surface p-3 transition-colors hover:border-line-strong has-[:checked]:border-leaf has-[:checked]:bg-leaf-tint">
              <input type="radio" name="outcome" value={value} checked={outcome === value} onChange={() => setOutcome(value)}
                className="mt-1 size-4 accent-[var(--color-leaf)]" />
              <span>
                <span className="block font-bold">{label}</span>
                <span className="block text-[0.95rem] text-ink-3">{hint}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <Field label="Personal note (optional)" htmlFor="decision-note" hint="Added to the email, after the main message.">
        <Textarea id="decision-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} className="min-h-24" />
      </Field>
      <Button type="button" onClick={() => setPreviewing(true)} disabled={!outcome}>Preview email</Button>
    </div>
  );
}
