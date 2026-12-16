"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useRef, useState, useTransition, type FormEvent } from "react";
import { submitOpenRequest, type OpenRequestState } from "./actions";
import { SubmitButton } from "@/components/submit-button";
import { Alert, Button, Field, Input, Select, Textarea } from "@/components/ui";
import type { OpenForm, Question } from "@/lib/open-requests/types";
import { friendlyAction } from "@/lib/forms/friendly-action";
import { Ink } from "@/components/ink";
import { FormGrowth, SeedDrops } from "@/components/form-growth";

const AGES = [
  { value: "under_13", label: "Under 13" },
  { value: "13_17", label: "13 to 17" },
  { value: "18_plus", label: "18 or older" },
] as const;

const initial: OpenRequestState = { error: null };
const submitRequest = friendlyAction(submitOpenRequest);

export function RequestForm({ form }: { form: OpenForm }) {
  const router = useRouter();
  const [age, setAge] = useState<string | null>(null);
  const [chosenAge, setChosenAge] = useState<string>("");
  const [track, setTrack] = useState("");
  // One random key per filled-in form: a double click or resend is stored once.
  const [submission] = useState(() => crypto.randomUUID());
  const [state, action, isPending] = useActionState(submitRequest, initial);
  const [transitionPending, startTransition] = useTransition();
  const pending = isPending || transitionPending;
  const e = state.fieldErrors ?? {};
  const formRef = useRef<HTMLFormElement>(null);

  // Something to fix: each field with a problem gives a short shake that dies away (globals.css .wobble).
  useEffect(() => {
    const form = formRef.current;
    if (!form || !state.fieldErrors) return;
    for (const el of form.querySelectorAll<HTMLElement>('[aria-invalid="true"]')) {
      const target = el.closest("fieldset") ?? el;
      target.classList.remove("wobble");
      void target.offsetWidth; // restart the animation
      target.classList.add("wobble");
      target.addEventListener("animationend", () => target.classList.remove("wobble"), { once: true });
    }
  }, [state]);

  if (!age) {
    return (
      <form
        className="space-y-6"
        data-seeds
        onSubmit={(ev) => {
          ev.preventDefault();
          if (!chosenAge) return;
          // Under 13: nothing is sent or saved.
          if (chosenAge === "under_13") router.push("/apply/not-eligible");
          else setAge(chosenAge);
        }}
      >
        <h1 className="text-[1.875rem] leading-tight sm:text-[2.25rem]"><Ink>Request an interview</Ink></h1>
        <p className="text-ink-2">No account needed. Fill in one form and the {form.cycle.name} team will email you.</p>
        <fieldset>
          <legend className="font-semibold">How old are you?</legend>
          <div className="mt-3 space-y-2">
            {AGES.map((o) => (
              <label key={o.value} className="flex cursor-pointer items-center gap-3 rounded-[var(--radius-control)] border border-line-mid bg-surface px-4 py-3 transition-colors hover:border-line-strong has-[:checked]:border-leaf has-[:checked]:bg-leaf-tint">
                <input type="radio" name="age_choice" value={o.value} required checked={chosenAge === o.value}
                  onChange={() => setChosenAge(o.value)} className="size-5 accent-[var(--color-leaf)]" />
                <span>{o.label}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <Button type="submit" disabled={!chosenAge}>Continue</Button>
        <SeedDrops />
      </form>
    );
  }

  const submit = (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    if (pending) return;
    const fd = new FormData(ev.currentTarget);
    // Submitting this way (not through the form's action) keeps what they typed if something needs fixing.
    startTransition(() => action(fd));
  };
  const department = form.tracks.find((t) => t.id === track);
  const questions = [...form.shared, ...(track ? form.byTrack[track] ?? [] : [])];

  return (
    <form ref={formRef} onSubmit={submit} className="space-y-6" noValidate data-seeds>
      <SeedDrops />
      {/* A leaf for each answer filled in, a flower when it's all done (components/form-growth.tsx). */}
      <div className="flex items-start justify-between gap-4">
        <h1 className="text-[1.875rem] leading-tight sm:text-[2.25rem]"><Ink>Request an interview</Ink></h1>
        <FormGrowth formRef={formRef} />
      </div>
      <p className="text-ink-2">No account needed. Send this form, then pick your interview time.</p>
      <input type="hidden" name="age" value={age} />
      <input type="hidden" name="submission" value={submission} />
      <input type="hidden" name="form_version" value={form.formVersionId} />
      <div aria-hidden="true" className="absolute -left-[10000px] h-px w-px overflow-hidden">
        <label htmlFor="website">Leave this empty</label>
        <input id="website" name="website" type="text" tabIndex={-1} autoComplete="off" defaultValue="" />
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="First name" htmlFor="first_name" error={e.first_name}>
          <Input data-grow id="first_name" name="first_name" autoComplete="given-name" maxLength={100} aria-invalid={!!e.first_name || undefined} />
        </Field>
        <Field label="Last name" htmlFor="last_name" error={e.last_name}>
          <Input data-grow id="last_name" name="last_name" autoComplete="family-name" maxLength={100} aria-invalid={!!e.last_name || undefined} />
        </Field>
      </div>
      <Field label="Email address" htmlFor="email" hint="We'll reply here." error={e.email}>
        <Input data-grow id="email" name="email" type="email" autoComplete="email" inputMode="email" maxLength={254} aria-invalid={!!e.email || undefined} />
      </Field>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Grade" htmlFor="grade" error={e.grade}>
          <Input data-grow id="grade" name="grade" maxLength={40} aria-invalid={!!e.grade || undefined} />
        </Field>
        <Field label="School" htmlFor="school" optional error={e.school}>
          <Input id="school" name="school" maxLength={200} />
        </Field>
      </div>
      {age === "13_17" && (
        <Field label="Parent or guardian's email" htmlFor="guardian_email" hint="Because you're under 18, we'll keep them in the loop." error={e.guardian_email}>
          <Input data-grow id="guardian_email" name="guardian_email" type="email" inputMode="email" maxLength={254} aria-invalid={!!e.guardian_email || undefined} />
        </Field>
      )}
      <Field label="When are you free for an interview?" htmlFor="times" hint="Days and times that work for you." error={e.times}>
        <Textarea data-grow id="times" name="times" maxLength={1000} className="min-h-20" aria-invalid={!!e.times || undefined} />
      </Field>
      <Field label="Department" htmlFor="track" hint={department?.description || undefined} error={e.track}>
        <Select data-grow id="track" name="track" value={track} onChange={(ev) => setTrack(ev.target.value)} aria-invalid={!!e.track || undefined}>
          <option value="">Choose…</option>
          {form.tracks.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </Select>
      </Field>

      {questions.length > 0 && (
        <section aria-labelledby="questions-title" className="space-y-6 border-t border-line pt-6">
          <h2 id="questions-title" className="text-xl">Your answers</h2>
          {questions.map((q) => <QuestionField key={q.id} q={q} error={e[`q_${q.id}`]} />)}
        </section>
      )}

      <div className="space-y-1.5">
        <label className="flex cursor-pointer items-start gap-3">
          <input data-grow type="checkbox" name="privacy" className="mt-1 size-5 shrink-0 accent-[var(--color-leaf)]" aria-invalid={!!e.privacy || undefined}
            aria-describedby={e.privacy ? "privacy-error" : undefined} />
          <span>I&apos;ve read the <Link href={age === "13_17" ? "/privacy?v=teen" : "/privacy"} target="_blank">privacy notice</Link>.</span>
        </label>
        {e.privacy && <p id="privacy-error" className="text-sm font-semibold text-danger" role="alert">{e.privacy}</p>}
      </div>

      {state.error && <Alert tone="danger">{state.error}</Alert>}
      <SubmitButton pending={pending} pendingLabel="Sending…">Send request</SubmitButton>
    </form>
  );
}

function QuestionField({ q, error }: { q: Question; error?: string }) {
  const id = `q-${q.id}`;
  const name = `q_${q.id}`;
  const describedBy = [q.help_text ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean).join(" ") || undefined;

  if (q.kind === "multi_choice" || q.kind === "yes_no") {
    const options = q.kind === "yes_no" ? [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }] : q.options.map((o) => ({ value: o, label: o }));
    return (
      <fieldset className="space-y-1.5" aria-describedby={describedBy} data-grow={q.required ? "" : undefined}>
        <legend className="font-semibold text-ink">
          {q.label}
          {!q.required && <span className="ml-1.5 font-normal text-ink-3">(optional)</span>}
        </legend>
        {q.help_text && <p id={`${id}-hint`} className="text-sm text-ink-3">{q.help_text}</p>}
        <div className={q.kind === "yes_no" ? "flex gap-6" : "space-y-2"}>
          {options.map((o) => (
            <label key={o.value} className="flex items-center gap-2">
              <input type={q.kind === "yes_no" ? "radio" : "checkbox"} name={name} value={o.value} className="size-5 accent-[var(--color-leaf)]" />
              {o.label}
            </label>
          ))}
        </div>
        {error && <p id={`${id}-error`} className="text-sm font-semibold text-danger" role="alert">{error}</p>}
      </fieldset>
    );
  }

  const common = { id, name, "aria-invalid": !!error || undefined, "data-grow": q.required ? "" : undefined };
  let control: React.ReactNode;
  if (q.kind === "long_text") control = <Textarea {...common} maxLength={q.max_length ?? 3000} />;
  else if (q.kind === "single_choice") {
    control = (
      <Select {...common} defaultValue="">
        <option value="">Choose…</option>
        {q.options.map((o) => <option key={o} value={o}>{o}</option>)}
      </Select>
    );
  } else {
    control = <Input {...common} type={q.kind === "url" ? "url" : "text"} maxLength={q.kind === "url" ? 500 : q.max_length ?? 300} placeholder={q.kind === "url" ? "https://" : undefined} />;
  }
  return (
    <Field label={q.label} htmlFor={id} hint={q.help_text || undefined} error={error} optional={!q.required}>
      {control}
    </Field>
  );
}
