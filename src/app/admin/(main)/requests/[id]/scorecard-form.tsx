"use client";

import { useActionState, useEffect, useRef, useTransition, type FormEvent } from "react";
import { LevelGauge } from "@/components/admin-motion";
import { saveScorecardAction, type ScorecardState } from "../actions";
import { Alert, Button, Field, Input, Textarea } from "@/components/ui";
import { friendlyAction } from "@/lib/forms/friendly-action";

const save = friendlyAction(saveScorecardAction);

export interface Criterion {
  id: string;
  name: string;
  description: string;
  levels: { level: number; descriptor: string }[];
}

export interface ScorecardValues {
  scorer: string;
  scores: Record<string, { score: number | null; note: string }>;
  recommendation: string | null;
  summary: string;
}

const RECOMMENDATIONS = [
  ["strong_yes", "Strong yes"],
  ["yes", "Yes"],
  ["no", "No"],
  ["strong_no", "Strong no"],
] as const;

const tile =
  "level-tile flex cursor-pointer flex-col gap-1 rounded-[var(--radius-control)] border border-line-mid bg-surface p-3 text-[0.95rem] hover:border-line-strong";

/** A leaf with a check that draws itself, beside "… scorecard is submitted." */
function LeafCheck() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" className="leaf-check size-6 shrink-0">
      <path className="leaf" d="M12 22C5 17 3.5 10 6 3.5c5 .6 10.5 3.7 13 9.5-1.5 5-4 7.6-7 9z" fill="var(--color-leaf)" />
      <path className="check" pathLength={1} d="M8.5 12.6l2.6 2.6 4.6-5.4" stroke="#fff" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** One interviewer's scorecard: a level per criterion, a recommendation and a summary. */
export function ScorecardForm({ requestId, criteria, initial }: { requestId: string; criteria: Criterion[]; initial?: ScorecardValues }) {
  const [state, action, isPending] = useActionState(save, { error: null } as ScorecardState);
  const [transitionPending, startTransition] = useTransition();
  const pending = isPending || transitionPending;
  const form = useRef<HTMLFormElement>(null);

  // After a successful save, clear the form for the next interviewer.
  useEffect(() => {
    if (state.savedAt) form.current?.reset();
  }, [state.savedAt]);

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
    startTransition(() => action(fd));
  };

  return (
    <form ref={form} onSubmit={submit} className="space-y-6">
      <input type="hidden" name="request" value={requestId} />
      <div className="max-w-sm">
        <Field label="Your name" htmlFor="scorer" hint="Saving again under the same name updates your scorecard.">
          <Input id="scorer" name="scorer" autoComplete="name" defaultValue={initial?.scorer} required maxLength={80} />
        </Field>
      </div>

      {criteria.map((c) => {
        const current = initial?.scores[c.id];
        return (
          <fieldset key={c.id} data-criterion={c.id} className="space-y-3 border-t border-line pt-5">
            <legend className="float-left flex w-full items-center justify-between gap-3 font-serif text-[1.15rem] font-bold">
              <span>{c.name}</span>
              {/* A dial whose needle swings to the level chosen (admin-motion.tsx). */}
              <LevelGauge name={`score:${c.id}`} levels={c.levels.length} initial={current?.score ?? undefined} />
            </legend>
            {c.description && <p className="clear-left text-[0.95rem] text-ink-3">{c.description}</p>}
            <input type="hidden" name="criterion" value={c.id} />
            <div className="clear-left grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {c.levels.map((l) => (
                <label key={l.level} className={tile}>
                  <span className="flex items-center gap-2">
                    <input type="radio" name={`score:${c.id}`} value={l.level} defaultChecked={current?.score === l.level}
                      aria-label={`${l.level} ${l.descriptor}`} className="size-4 accent-[var(--color-leaf)]" />
                    <span className="font-serif text-[1.2rem] font-extrabold leading-none text-leaf-dark" aria-hidden="true">{l.level}</span>
                  </span>
                  <span className="text-ink-2" aria-hidden="true">{l.descriptor}</span>
                </label>
              ))}
            </div>
            <Field label={`Note on ${c.name} (optional)`} htmlFor={`note-${c.id}`}>
              <Input id={`note-${c.id}`} name={`note:${c.id}`} defaultValue={current?.note} maxLength={2000} placeholder="What you saw or heard" />
            </Field>
          </fieldset>
        );
      })}

      <fieldset className="border-t border-line pt-5">
        <legend className="float-left w-full font-serif text-[1.15rem] font-bold">Recommendation</legend>
        <div className="clear-left flex flex-wrap gap-2 pt-3">
          {RECOMMENDATIONS.map(([value, label]) => (
            <label key={value} className={`${tile} min-h-11 flex-row items-center px-4 py-2 font-semibold`}>
              <input type="radio" name="recommendation" value={value} defaultChecked={initial?.recommendation === value} className="size-4 accent-[var(--color-leaf)]" />
              {label}
            </label>
          ))}
        </div>
      </fieldset>

      <Field label="Summary" htmlFor="summary" hint="A few sentences the team will read before deciding.">
        <Textarea id="summary" name="summary" defaultValue={initial?.summary} maxLength={4000} />
      </Field>

      {state.error && <Alert tone="danger">{state.error}</Alert>}
      {state.done && !state.error && (
        <Alert tone="success">
          <span className="flex items-center gap-2.5">
            {state.done.endsWith("submitted.") && <LeafCheck />}
            {state.done}
          </span>
        </Alert>
      )}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" name="intent" value="submit" disabled={pending}>{pending ? "Saving…" : "Submit scorecard"}</Button>
        <Button type="submit" name="intent" value="draft" variant="secondary" disabled={pending}>Save draft</Button>
      </div>
    </form>
  );
}
