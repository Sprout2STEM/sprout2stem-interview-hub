"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { roomAction } from "../actions";
import { Alert, Badge, Button } from "@/components/ui";
import { VideoCall } from "@/components/video-call";

interface State {
  present: number;
  required: number;
  applicant: string | null;
  panel: { name: string; present: boolean }[];
  recordingConsent?: boolean;
}

/**
 * The interviewer's side of the waiting room. Presence is kept by a heartbeat every 15 seconds.
 * The Admit button is enforced by the database: it fails unless enough assigned interviewers
 * are present (hub.admit_applicant).
 */
export function RoomPanel({ interviewId, canJoin, meetingUrl, isOnline, applicantName = "interview" }: { interviewId: string; canJoin: boolean; meetingUrl: string | null; isOnline: boolean; applicantName?: string }) {
  const [state, setState] = useState<State | null>(null);
  const [joined, setJoined] = useState(false);
  const [message, setMessage] = useState<{ tone: "danger" | "success"; text: string } | null>(null);
  const [pending, start] = useTransition();

  const refresh = useCallback(async () => {
    const res = await fetch(`/api/room/${interviewId}`, { cache: "no-store" });
    if (res.ok) setState(await res.json());
  }, [interviewId]);

  useEffect(() => {
    const first = setTimeout(refresh, 0);
    const poll = setInterval(refresh, 4000);
    return () => { clearTimeout(first); clearInterval(poll); };
  }, [refresh]);

  useEffect(() => {
    if (!joined) return;
    const beat = setInterval(() => {
      void fetch(`/api/room/${interviewId}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "heartbeat" }) });
    }, 15_000);
    const leave = () => navigator.sendBeacon?.(`/api/room/${interviewId}`, new Blob([JSON.stringify({ action: "leave" })], { type: "application/json" }));
    window.addEventListener("pagehide", leave);
    return () => { clearInterval(beat); window.removeEventListener("pagehide", leave); };
  }, [joined, interviewId]);

  function act(action: "enter" | "admit" | "deny" | "leave") {
    start(async () => {
      const res = await roomAction(interviewId, action);
      setMessage(res.error ? { tone: "danger", text: res.error } : { tone: "success", text: res.ok ?? "Done" });
      if (!res.error && action === "enter") setJoined(true);
      if (!res.error && action === "leave") setJoined(false);
      await refresh();
    });
  }

  const enough = (state?.present ?? 0) >= (state?.required ?? 2);
  const applicantLabel: Record<string, string> = { waiting: "Waiting to be admitted", admitted: "Admitted", left: "Left the room", denied: "Removed", away: "Waiting (connection quiet)" };

  return (
    <div className="space-y-4">
      {!canJoin && <p className="text-ink-2">The room opens 15 minutes before the interview and closes 30 minutes after it ends.</p>}
      {canJoin && !joined && <Button onClick={() => act("enter")} disabled={pending}>Join the room</Button>}
      {joined && (
        <div className="flex flex-wrap gap-2">
          {isOnline && meetingUrl && <a href={meetingUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center rounded-[var(--radius-control)] border border-line-strong bg-surface px-4 font-semibold text-ink no-underline hover:bg-sunken">Open Google Meet (backup)</a>}
          <Button variant="secondary" onClick={() => act("leave")} disabled={pending}>Leave the room</Button>
        </div>
      )}
      {joined && isOnline && (
        <div className="rounded-[var(--radius-control)] border border-line p-3">
          <p className="mb-2 font-semibold">Video call</p>
          <VideoCall interviewId={interviewId} backupUrl={meetingUrl} joinLabel="Start the video call" host
            recordingAllowed={!!state?.recordingConsent} recordingName={`interview-${applicantName}`} />
          <p className="mt-2 text-sm text-ink-3">Your panel can talk here before you admit the applicant. The applicant can join only after you admit them. {state?.recordingConsent ? "The applicant agreed to recording." : "The applicant hasn't agreed to recording."}</p>
        </div>
      )}

      {state && (
        <div className="rounded-[var(--radius-control)] border border-line p-3">
          <p className="font-semibold">Interviewers present: {state.present} of {state.required} required</p>
          <ul className="mt-1 text-sm">
            {state.panel.map((p) => <li key={p.name}>{p.present ? "● " : "○ "}{p.name}<span className="sr-only">{p.present ? " present" : " not present"}</span></li>)}
          </ul>
          <p className="mt-3 font-semibold">Applicant</p>
          <p>{state.applicant ? applicantLabel[state.applicant] ?? state.applicant : "Not in the waiting room yet"}</p>
          {joined && state.applicant && ["waiting", "away"].includes(state.applicant) && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Button onClick={() => act("admit")} disabled={pending || !enough}>Admit applicant</Button>
              <Button variant="quiet" onClick={() => act("deny")} disabled={pending}>Remove from waiting room</Button>
              {!enough && <Badge tone="pollen">Waiting for a second interviewer</Badge>}
            </div>
          )}
        </div>
      )}
      {message && <Alert tone={message.tone}>{message.text}</Alert>}
    </div>
  );
}
