"use client";

import { useRef, useState, useTransition } from "react";
import { saveRecommendation, saveScore, submitScorecard } from "../actions";
import { Alert, Button, Textarea, cx } from "@/components/ui";

interface Criterion { id: string; name: string; description: string; levels: { level: number; descriptor: string }[] }
interface Score { criterion_id: string; score: number | null; evidence: string }

const RECS = [["strong_yes", "Strong yes"], ["yes", "Yes"], ["no", "No"], ["strong_no", "Strong no"]] as const;
const MIN = 20;

/** Draft scorecard with autosave. Scores and evidence save on change; submission locks the card. */
export function ScorecardEditor({ scorecardId, interviewId, criteria, initialScores, initialRecommendation, initialSummary }: {
  scorecardId: string; interviewId: string; criteria: Criterion[]; initialScores: Score[]; initialRecommendation: string | null; initialSummary: string;
}) {
  const [scores, setScores] = useState<Record<string, Score>>(Object.fromEntries(initialScores.map((s) => [s.criterion_id, s])));
  const [rec, setRec] = useState(initialRecommendation);
  const [summary, setSummary] = useState(initialSummary);
  const [status, setStatus] = useState<string>("Saved automatically");
  const [message, setMessage] = useState<{ tone: "danger" | "success"; text: string } | null>(null);
  const [pending, start] = useTransition();
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  function queue(key: string, fn: () => Promise<{ error: string | null }>, delay = 800) {
    setStatus("Saving…");
    clearTimeout(timers.current[key]);
    timers.current[key] = setTimeout(async () => {
      const res = await fn();
      setStatus(res.error ? res.error : "All changes saved");
    }, delay);
  }

  function setScore(criterionId: string, patch: Partial<Score>) {
    const next = { ...(scores[criterionId] ?? { criterion_id: criterionId, score: null, evidence: "" }), ...patch };
    setScores((s) => ({ ...s, [criterionId]: next }));
    queue(criterionId, () => saveScore({ scorecardId, criterionId, score: next.score, evidence: next.evidence }), patch.score !== undefined ? 0 : 800);
  }

  const incomplete = criteria.filter((c) => !scores[c.id]?.score || (scores[c.id]?.evidence.trim().length ?? 0) < MIN);

  function submit() {
    start(async () => {
      await Promise.all(Object.values(timers.current).map(() => new Promise((r) => setTimeout(r, 900))));
      const res = await submitScorecard(scorecardId, interviewId);
      setMessage(res.error ? { tone: "danger", text: res.error } : { tone: "success", text: res.ok ?? "Submitted" });
    });
  }

  return (
    <div className="space-y-6">
      <p aria-live="polite" className="text-sm text-ink-3">{status}</p>
      {criteria.map((c) => {
        const s = scores[c.id];
        const evidenceLen = s?.evidence.trim().length ?? 0;
        return (
          <fieldset key={c.id} className="rounded-[var(--radius-panel)] border border-line p-4">
            <legend className="px-1 text-lg font-bold">{c.name}</legend>
            {c.description && <p className="text-ink-2">{c.description}</p>}
            <div className="mt-3 grid gap-2 sm:grid-cols-4" role="radiogroup" aria-label={`${c.name} score`}>
              {c.levels.map((l) => (
                <label key={l.level} className={cx("flex cursor-pointer flex-col gap-1 rounded-[var(--radius-control)] border p-3 text-sm",
                  s?.score === l.level ? "border-leaf bg-leaf-tint" : "border-line hover:border-line-strong")}>
                  <span className="flex items-center gap-2 font-bold">
                    <input type="radio" name={`score-${c.id}`} checked={s?.score === l.level} onChange={() => setScore(c.id, { score: l.level })} className="size-4 accent-[var(--color-leaf)]" />
                    {l.level}
                  </span>
                  <span className="text-ink-2">{l.descriptor}</span>
                </label>
              ))}
            </div>
            <label htmlFor={`ev-${c.id}`} className="mt-4 block font-semibold">Evidence</label>
            <p className="text-sm text-ink-3">What did the applicant say or do that supports this score?</p>
            <Textarea id={`ev-${c.id}`} className="mt-1.5 min-h-20" value={s?.evidence ?? ""} maxLength={4000}
              onChange={(e) => setScore(c.id, { evidence: e.target.value })} aria-describedby={`ev-${c.id}-count`} />
            <p id={`ev-${c.id}-count`} className={cx("mt-1 text-sm", evidenceLen < MIN ? "text-ink-3" : "text-leaf-dark")}>
              {evidenceLen < MIN ? `${MIN - evidenceLen} more characters needed` : "Enough evidence"}
            </p>
          </fieldset>
        );
      })}

      <fieldset className="rounded-[var(--radius-panel)] border border-line p-4">
        <legend className="px-1 text-lg font-bold">Overall recommendation</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {RECS.map(([v, l]) => (
            <label key={v} className={cx("cursor-pointer rounded-[var(--radius-control)] border px-4 py-2 font-semibold has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-offset-1 has-[:focus-visible]:outline-sky", rec === v ? "border-leaf bg-leaf-tint" : "border-line")}>
              <input type="radio" name="recommendation" className="sr-only" checked={rec === v}
                onChange={() => { setRec(v); queue("rec", () => saveRecommendation({ scorecardId, recommendation: v, summary }), 0); }} />
              {l}
            </label>
          ))}
        </div>
        <label htmlFor="summary" className="mt-4 block font-semibold">Summary <span className="font-normal text-ink-3">(optional)</span></label>
        <Textarea id="summary" className="mt-1.5 min-h-20" value={summary} maxLength={4000}
          onChange={(e) => { setSummary(e.target.value); queue("rec", () => saveRecommendation({ scorecardId, recommendation: rec, summary: e.target.value })); }} />
      </fieldset>

      {message && <Alert tone={message.tone}>{message.text}</Alert>}
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={submit} disabled={pending || incomplete.length > 0 || !rec}>{pending ? "Submitting…" : "Submit scorecard"}</Button>
        <p className="text-sm text-ink-3">
          {incomplete.length > 0 ? `${incomplete.length} ${incomplete.length === 1 ? "criterion needs" : "criteria need"} a score and evidence.` : !rec ? "Choose an overall recommendation." : "Once submitted, changes are recorded as amendments."}
        </p>
      </div>
    </div>
  );
}
