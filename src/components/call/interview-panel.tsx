"use client";

import { useEffect, useRef, useState } from "react";
import { ScorecardForm, type Criterion } from "@/app/admin/(main)/requests/[id]/scorecard-form";

/**
 * Beside the video in an interview, for the team: the department's questions with a timer for each,
 * private notes (saved to the request as you type, under your name), and the scorecard. The applicant
 * never sees any of it.
 */
export interface KitQuestion { position: number; prompt: string; guidance: string; minutes: number }
export interface InterviewTools {
  requestId: string;
  kit: KitQuestion[];
  criteria: Criterion[];
  /** Notes already saved for this request, by author name. */
  notes: { author: string; body: string }[];
  saveNote: (author: string, body: string) => Promise<{ ok: boolean; error?: string }>;
}

type Tab = "questions" | "notes" | "scorecard";
const TABS: [Tab, string][] = [["questions", "Questions"], ["notes", "Notes"], ["scorecard", "Scorecard"]];
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export function InterviewPanel({ tools, myName }: { tools: InterviewTools; myName: string }) {
  const [tab, setTab] = useState<Tab>("questions");
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div role="group" aria-label="Interview" className="flex shrink-0 gap-1 px-4 pb-2">
        {TABS.map(([t, label]) => (
          <button key={t} type="button" aria-pressed={tab === t} onClick={() => setTab(t)}
            className={`min-h-9 rounded-full px-3.5 text-sm font-semibold ${tab === t ? "call-panel-btn-on" : "call-panel-btn"}`}>{label}</button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        {/* Kept mounted so the timers and an unsaved note survive switching tabs. */}
        <div hidden={tab !== "questions"}><Questions kit={tools.kit} /></div>
        <div hidden={tab !== "notes"}><Notes tools={tools} myName={myName} /></div>
        <div hidden={tab !== "scorecard"} className="call-scorecard">
          {tools.criteria.length ? <ScorecardForm requestId={tools.requestId} criteria={tools.criteria} initial={{ scorer: myName, scores: {}, recommendation: null, summary: "" }} />
            : <p className="call-muted text-sm">This department has no scoring rubric yet.</p>}
        </div>
      </div>
    </div>
  );
}

/** The kit's questions; each has a timer (one runs at a time) that turns amber past its suggested minutes. */
function Questions({ kit }: { kit: KitQuestion[] }) {
  const [spent, setSpent] = useState<number[]>(() => kit.map(() => 0));
  const [running, setRunning] = useState<number | null>(null);
  useEffect(() => {
    if (running === null) return;
    let last = Date.now();
    const id = setInterval(() => {
      const now = Date.now();
      const dt = (now - last) / 1000;
      last = now;
      setSpent((all) => all.map((s, i) => (i === running ? s + dt : s)));
    }, 250);
    return () => clearInterval(id);
  }, [running]);
  if (kit.length === 0) return <p className="call-muted text-sm">This department has no interview questions yet.</p>;
  return (
    <ol className="space-y-3">
      {kit.map((q, i) => {
        const over = spent[i]! > q.minutes * 60;
        return (
          <li key={q.position} data-question={q.position} className={`call-question rounded-2xl p-3 ${running === i ? "is-running" : ""}`}>
            <p className="font-semibold"><span className="call-muted mr-1.5">{q.position}.</span>{q.prompt}</p>
            {q.guidance && <p className="call-muted mt-1 text-sm">{q.guidance}</p>}
            <div className="mt-2 flex items-center gap-2">
              <button type="button" onClick={() => setRunning(running === i ? null : i)} aria-pressed={running === i}
                className={`min-h-8 rounded-full px-3 text-sm font-semibold ${running === i ? "call-panel-btn-on" : "call-panel-btn"}`}>
                {running === i ? "Pause" : spent[i] ? "Resume" : "Start"}
              </button>
              <span data-timer className={`font-mono text-sm tabular-nums ${over ? "call-over" : "call-muted"}`}>{clock(spent[i]!)} / {q.minutes}:00</span>
              {running === i && i < kit.length - 1 && (
                <button type="button" onClick={() => setRunning(i + 1)} className="call-panel-btn ml-auto min-h-8 rounded-full px-3 text-sm font-semibold">Next question</button>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** Your private notes for this interview: saved a moment after you stop typing, kept on the request. */
function Notes({ tools, myName }: { tools: InterviewTools; myName: string }) {
  const [text, setText] = useState(() => tools.notes.find((n) => n.author === myName)?.body ?? "");
  const [state, setState] = useState<"saved" | "saving" | "typing" | { error: string } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(text);
  const save = async () => {
    setState("saving");
    const result = await tools.saveNote(myName, latest.current).catch(() => ({ ok: false, error: "Couldn't reach the Hub. Your note is still here; it will save when you type again." }));
    setState(result.ok ? "saved" : { error: result.error ?? "Couldn't save. Try again." });
  };
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  return (
    <div>
      <label htmlFor="call-notes" className="block text-sm font-semibold">Your notes on this interview</label>
      <textarea id="call-notes" value={text} maxLength={20000} rows={12} placeholder="Only the team sees these. They're kept on the request, under your name."
        onChange={(e) => {
          setText(e.target.value);
          latest.current = e.target.value;
          setState("typing");
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(() => void save(), 800);
        }}
        className="call-chat-input mt-1.5 w-full resize-y rounded-2xl px-3.5 py-2.5 text-[0.95rem]" />
      <p role="status" className={`mt-1.5 text-sm ${typeof state === "object" && state ? "call-chat-problem font-semibold" : "call-muted"}`}>
        {state === "saving" ? "Saving…" : state === "saved" ? "Saved to the request." : typeof state === "object" && state ? state.error : "Saved as you type."}
      </p>
    </div>
  );
}
