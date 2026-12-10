"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { saveChoicesAction, submitApplicationAction } from "../actions";
import { Alert, Button, Field, Input, Select, Textarea, cx } from "@/components/ui";

interface Track { id: string; name: string; department: string; description: string }
interface Question {
  id: string; track_id: string | null; kind: string; label: string; help_text: string; required: boolean; options: string[]; max_length: number | null;
}
type SaveState = "idle" | "saving" | "saved" | "error" | "offline";

export function ApplicationEditor(props: {
  applicationId: string; status: string; editable: boolean; maxChoices: number; ranked: boolean;
  /** The department came from an application password, so it's shown, not chosen. */
  departmentFromCode?: boolean;
  tracks: Track[]; initialChoices: string[]; questions: Question[]; initialAnswers: Record<string, unknown>;
}) {
  const { applicationId, editable, maxChoices, ranked, tracks, questions } = props;
  const [choices, setChoices] = useState<string[]>(props.initialChoices);
  const [answers, setAnswers] = useState<Record<string, unknown>>(props.initialAnswers);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [choiceMsg, setChoiceMsg] = useState<string | null>(null);
  const [submitMsg, setSubmitMsg] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const [pending, startTransition] = useTransition();
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const pendingSaves = useRef<Record<string, unknown>>({});
  // Saves for one question run one after another, so an older value can never land after a newer one.
  const chains = useRef<Record<string, Promise<boolean>>>({});
  const inFlight = useRef(0);

  const storageKey = `hub-draft-${applicationId}`;

  const send = useCallback(async (questionId: string, value: unknown): Promise<boolean> => {
    inFlight.current++;
    setSaveState("saving");
    let ok = false;
    try {
      const res = await fetch("/api/applicant/answers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ applicationId, questionId, value }),
      });
      const body = (await res.json()) as { ok: boolean; error?: string };
      if (body.ok) {
        ok = true;
        if (pendingSaves.current[questionId] === value) delete pendingSaves.current[questionId]; // unless edited again meanwhile
        setErrors((e) => { const n = { ...e }; delete n[questionId]; return n; });
      } else {
        setErrors((e) => ({ ...e, [questionId]: body.error ?? "Couldn't save." }));
        setSaveState("error");
      }
    } catch {
      setSaveState("offline");
    } finally {
      inFlight.current--;
    }
    // "All changes saved" only when nothing is waiting or on its way.
    if (ok && inFlight.current === 0 && Object.keys(pendingSaves.current).length === 0) setSaveState("saved");
    try { localStorage.setItem(storageKey, JSON.stringify(pendingSaves.current)); } catch { /* storage unavailable */ }
    return ok;
  }, [applicationId, storageKey]);

  const persist = useCallback((questionId: string, value: unknown): Promise<boolean> => {
    const next = (chains.current[questionId] ?? Promise.resolve(true)).then(() => send(questionId, value));
    chains.current[questionId] = next;
    return next;
  }, [send]);

  // Retry unsaved answers kept in the browser (e.g. after losing the connection).
  useEffect(() => {
    let stored: Record<string, unknown> = {};
    try { stored = JSON.parse(localStorage.getItem(storageKey) ?? "{}"); } catch { stored = {}; }
    const retry = setTimeout(() => {
      for (const [q, v] of Object.entries(stored)) {
        pendingSaves.current[q] = v;
        void persist(q, v);
      }
    }, 0);
    const online = () => Object.entries(pendingSaves.current).forEach(([q, v]) => void persist(q, v));
    window.addEventListener("online", online);
    return () => {
      clearTimeout(retry);
      window.removeEventListener("online", online);
    };
  }, [persist, storageKey]);

  function update(questionId: string, value: unknown, immediate = false) {
    setAnswers((a) => ({ ...a, [questionId]: value }));
    pendingSaves.current[questionId] = value;
    clearTimeout(timers.current[questionId]);
    timers.current[questionId] = setTimeout(() => void persist(questionId, value), immediate ? 0 : 1500);
  }

  function toggleChoice(trackId: string) {
    const next = choices.includes(trackId) ? choices.filter((c) => c !== trackId) : [...choices, trackId];
    if (next.length > maxChoices) {
      setChoiceMsg(`You can choose up to ${maxChoices}. Remove one first.`);
      return;
    }
    saveChoiceList(next);
  }
  function move(trackId: string, dir: -1 | 1) {
    const i = choices.indexOf(trackId);
    const j = i + dir;
    if (j < 0 || j >= choices.length) return;
    const next = [...choices];
    [next[i], next[j]] = [next[j]!, next[i]!];
    saveChoiceList(next);
  }
  function saveChoiceList(next: string[]) {
    setChoices(next);
    setChoiceMsg(null);
    if (next.length === 0) return;
    startTransition(async () => {
      const res = await saveChoicesAction(applicationId, next);
      setChoiceMsg(res.error ?? "Saved");
    });
  }

  function submit() {
    startTransition(async () => {
      // Save everything still waiting first, so the server checks (and keeps) the latest answers.
      for (const t of Object.values(timers.current)) clearTimeout(t);
      const saved = await Promise.all(Object.entries(pendingSaves.current).map(([q, v]) => persist(q, v)));
      await Promise.all(Object.values(chains.current));
      if (saved.some((ok) => !ok)) {
        setSubmitMsg({ tone: "danger", text: "Some answers couldn't be saved. Check the highlighted questions and your connection, then try again." });
        return;
      }
      const res = await submitApplicationAction(applicationId);
      setSubmitMsg(res.error ? { tone: "danger", text: res.error } : { tone: "success", text: res.ok ?? "Submitted" });
    });
  }

  const visible = questions.filter((q) => !q.track_id || choices.includes(q.track_id));
  const common = visible.filter((q) => !q.track_id);
  const missing = visible.filter((q) => q.required && isEmpty(answers[q.id]));
  const trackById = Object.fromEntries(tracks.map((t) => [t.id, t]));

  return (
    <div className="space-y-12">
      <div aria-live="polite" className="sticky top-0 z-10 -mx-4 flex items-center justify-end bg-paper/95 px-4 py-2 text-sm backdrop-blur-[2px] sm:-mx-6 sm:px-6">
        <SaveIndicator state={saveState} />
      </div>

      {props.departmentFromCode ? (
        <section aria-labelledby="choices-title" className="space-y-2">
          <h2 id="choices-title" className="text-xl">Department</h2>
          <p className="rounded-[var(--radius-panel)] border border-line bg-surface px-4 py-3.5">
            <span className="block font-semibold">{choices.map((id) => trackById[id]?.department).join(", ")}</span>
            <span className="block text-ink-2">Set by your application password.</span>
          </p>
        </section>
      ) : (
      <section aria-labelledby="choices-title" className="space-y-4">
        <div>
          <h2 id="choices-title" className="text-xl">Departments</h2>
          <p className="mt-1 text-ink-2">
            Choose up to {maxChoices}. {ranked && maxChoices > 1 && "Put your first choice at the top — your first choice leads your interview."}
          </p>
        </div>
        <ul className="divide-y divide-line rounded-[var(--radius-panel)] border border-line bg-surface">
          {tracks.map((t) => {
            const chosen = choices.includes(t.id);
            return (
              <li key={t.id} className="flex items-start gap-3 px-4 py-3.5">
                <input id={`track-${t.id}`} type="checkbox" checked={chosen} disabled={!editable || pending}
                  onChange={() => toggleChoice(t.id)} className="mt-1 size-5 shrink-0 accent-[var(--color-leaf)]" />
                <label htmlFor={`track-${t.id}`} className="min-w-0 flex-1 cursor-pointer">
                  <span className="block font-semibold">{t.department}</span>
                  {t.description && <span className="block text-ink-2">{t.description}</span>}
                </label>
              </li>
            );
          })}
        </ul>
        {ranked && choices.length > 1 && (
          <div>
            <p className="font-semibold">Your order</p>
            <ol className="mt-2 space-y-2">
              {choices.map((id, i) => (
                <li key={id} className="flex items-center gap-3 rounded-[var(--radius-control)] border border-line bg-surface px-3 py-2">
                  <span className="w-6 text-center font-bold text-leaf-dark" aria-hidden="true">{i + 1}</span>
                  <span className="flex-1">{trackById[id]?.department}</span>
                  <Button type="button" variant="quiet" className="min-h-9 px-2" disabled={!editable || i === 0} onClick={() => move(id, -1)} aria-label={`Move ${trackById[id]?.department} up`}>↑</Button>
                  <Button type="button" variant="quiet" className="min-h-9 px-2" disabled={!editable || i === choices.length - 1} onClick={() => move(id, 1)} aria-label={`Move ${trackById[id]?.department} down`}>↓</Button>
                </li>
              ))}
            </ol>
          </div>
        )}
        {choiceMsg && <p role="status" className={cx("text-sm", choiceMsg === "Saved" ? "text-leaf-dark" : "text-danger")}>{choiceMsg}</p>}
      </section>
      )}

      <section aria-labelledby="questions-title" className="space-y-7">
        <h2 id="questions-title" className="text-xl">About you</h2>
        {common.map((q) => <QuestionInput key={q.id} q={q} value={answers[q.id]} error={errors[q.id]} disabled={!editable} onChange={update} />)}
      </section>

      {choices.map((trackId) => {
        const qs = visible.filter((q) => q.track_id === trackId);
        if (qs.length === 0) return null;
        return (
          <section key={trackId} aria-labelledby={`t-${trackId}`} className="space-y-7">
            <h2 id={`t-${trackId}`} className="text-xl">{trackById[trackId]?.department} questions</h2>
            {qs.map((q) => <QuestionInput key={q.id} q={q} value={answers[q.id]} error={errors[q.id]} disabled={!editable} onChange={update} />)}
          </section>
        );
      })}

      {editable && (
        <section aria-labelledby="submit-title" className="rounded-[var(--radius-panel)] border border-line bg-surface p-5">
          <h2 id="submit-title" className="text-xl">{props.status === "submitted" ? "Update your submission" : "Submit"}</h2>
          {choices.length === 0 && <p className="mt-2 text-ink-2">Choose at least one department.</p>}
          {missing.length > 0 && (
            <div className="mt-2 text-ink-2">
              <p>{missing.length} required {missing.length === 1 ? "question still needs" : "questions still need"} an answer:</p>
              <ul className="mt-1 list-disc pl-5">{missing.map((q) => <li key={q.id}><a href={`#q-${q.id}`}>{q.label}</a></li>)}</ul>
            </div>
          )}
          {submitMsg && <div className="mt-3"><Alert tone={submitMsg.tone}>{submitMsg.text}</Alert></div>}
          {submitMsg?.tone === "success" && (
            <a href="/portal/interview" className="mt-3 inline-flex min-h-11 items-center rounded-[var(--radius-control)] bg-leaf px-4 font-semibold text-white no-underline hover:bg-leaf-dark">
              Next: request an interview
            </a>
          )}
          <Button type="button" className="mt-4" onClick={submit} disabled={pending || choices.length === 0 || missing.length > 0}>
            {pending ? "Submitting…" : props.status === "submitted" ? "Update my submission" : "Submit application"}
          </Button>
        </section>
      )}
    </div>
  );
}

function isEmpty(v: unknown) {
  return v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0);
}

function SaveIndicator({ state }: { state: SaveState }) {
  const text = { idle: "Your answers save automatically", saving: "Saving…", saved: "All changes saved", error: "Some answers need attention", offline: "You're offline — we'll save when you reconnect" }[state];
  return <span className={cx(state === "error" || state === "offline" ? "font-semibold text-danger" : "text-ink-3")}>{text}</span>;
}

function QuestionInput({ q, value, error, disabled, onChange }: {
  q: Question; value: unknown; error?: string; disabled: boolean; onChange: (id: string, v: unknown, immediate?: boolean) => void;
}) {
  const id = `q-${q.id}`;
  const common = { id, disabled, "aria-invalid": !!error || undefined, "aria-describedby": error ? `${id}-error` : q.help_text ? `${id}-hint` : undefined };
  const label = q.required ? q.label : q.label;
  const str = typeof value === "string" ? value : "";
  let control: React.ReactNode;
  switch (q.kind) {
    case "long_text":
      control = (
        <>
          <Textarea {...common} value={str} maxLength={q.max_length ?? 3000} onChange={(e) => onChange(q.id, e.target.value)} onBlur={(e) => onChange(q.id, e.target.value, true)} />
          <p className="text-right text-sm text-ink-3">{str.length} / {q.max_length ?? 3000}</p>
        </>
      );
      break;
    case "single_choice":
      control = (
        <Select {...common} value={str} onChange={(e) => onChange(q.id, e.target.value, true)}>
          <option value="">Choose…</option>
          {q.options.map((o) => <option key={o}>{o}</option>)}
        </Select>
      );
      break;
    case "multi_choice": {
      const arr = Array.isArray(value) ? (value as string[]) : [];
      control = (
        <div className="space-y-2">
          {q.options.map((o) => (
            <label key={o} className="flex items-center gap-2">
              <input type="checkbox" disabled={disabled} checked={arr.includes(o)} className="size-5 accent-[var(--color-leaf)]"
                onChange={(e) => onChange(q.id, e.target.checked ? [...arr, o] : arr.filter((x) => x !== o), true)} />
              {o}
            </label>
          ))}
        </div>
      );
      break;
    }
    case "yes_no":
      control = (
        <div className="flex gap-6">
          {["yes", "no"].map((o) => (
            <label key={o} className="flex items-center gap-2">
              <input type="radio" name={id} disabled={disabled} checked={str === o} onChange={() => onChange(q.id, o, true)} className="size-5 accent-[var(--color-leaf)]" />
              {o === "yes" ? "Yes" : "No"}
            </label>
          ))}
        </div>
      );
      break;
    default:
      control = (
        <Input {...common} type={q.kind === "url" ? "url" : "text"} value={str} maxLength={q.max_length ?? 300}
          placeholder={q.kind === "url" ? "https://" : undefined}
          onChange={(e) => onChange(q.id, e.target.value)} onBlur={(e) => onChange(q.id, e.target.value, true)} />
      );
  }
  return (
    <Field label={label} htmlFor={id} hint={q.help_text || undefined} error={error} optional={!q.required}>
      {control}
    </Field>
  );
}
