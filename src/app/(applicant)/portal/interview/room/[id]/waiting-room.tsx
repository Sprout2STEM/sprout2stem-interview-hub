"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Alert } from "@/components/ui";
import { VideoCall } from "@/components/video-call";

interface State { present: number; required: number; status: string | null; meetingUrl: string | null }

export function WaitingRoom({ interviewId }: { interviewId: string }) {
  const [state, setState] = useState<State | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let stopped = false;
    const post = (action: string) =>
      fetch(`/api/room/${interviewId}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }) });

    async function enter() {
      const res = await post("enter");
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { code?: string };
        setProblem({
          guardian_ack_required: "A parent or guardian needs to acknowledge our email before you can join. Ask them to check their inbox.",
          room_closed: "The waiting room opens 15 minutes before your interview.",
          admission_denied: "Your interviewers removed you from the waiting room. Contact the recruitment team if this seems wrong.",
        }[body.code ?? ""] ?? "We couldn't open the waiting room. Refresh the page to try again.");
        return false;
      }
      return true;
    }
    async function poll() {
      const res = await fetch(`/api/room/${interviewId}`, { cache: "no-store" });
      if (res.ok && !stopped) setState(await res.json());
    }

    let beat: ReturnType<typeof setInterval> | undefined;
    let pollTimer: ReturnType<typeof setInterval> | undefined;
    void enter().then((ok) => {
      if (!ok || stopped) return;
      void poll();
      pollTimer = setInterval(poll, 4000);
      beat = setInterval(() => void post("heartbeat"), 15_000);
    });
    const leave = () => navigator.sendBeacon?.(`/api/room/${interviewId}`, new Blob([JSON.stringify({ action: "leave" })], { type: "application/json" }));
    window.addEventListener("pagehide", leave);
    return () => {
      stopped = true;
      clearInterval(beat);
      clearInterval(pollTimer);
      window.removeEventListener("pagehide", leave);
    };
  }, [interviewId]);

  if (problem) return <Alert tone="warning">{problem}</Alert>;
  if (!state) return <p className="text-ink-2">Connecting…</p>;

  if (state.status === "admitted") {
    return (
      <div className="space-y-5 rounded-[var(--radius-panel)] border border-leaf/40 bg-surface p-6">
        <p className="text-xl font-bold">You&apos;re in. Your interviewers are ready.</p>
        <p className="text-ink-2">Your interview happens right here. Join the video call and allow your camera and microphone when your browser asks.</p>
        <VideoCall interviewId={interviewId} backupUrl={state.meetingUrl} joinLabel="Join the video call" />
        {state.meetingUrl && (
          <p className="text-sm text-ink-3">
            Video not working? <a href={state.meetingUrl} target="_blank" rel="noopener noreferrer">Open Google Meet</a> instead (it opens in a new tab; keep this one open).
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4" aria-live="polite">
      <div className="rounded-[var(--radius-panel)] border border-line bg-surface p-6">
        <p className="text-xl font-bold">{state.status === "admitted" ? "Admitted — waiting for the meeting link" : "Waiting for your interviewers"}</p>
        <p className="mt-2 text-ink-2">
          {state.present >= state.required
            ? (state.required === 1 ? "Your interviewer is here and will let you in shortly." : "Your interviewers are here and will let you in shortly.")
            : `${state.present} of ${state.required} interviewer${state.required === 1 ? " has" : "s have"} joined. You'll be let in once ${state.required === 2 ? "both are" : state.required === 1 ? "they're" : "they're all"} here.`}
        </p>
      </div>
      <p className="text-sm text-ink-3">While you wait: <Link href="/portal/interview/check">test your camera and microphone</Link> (opens on this tab — come back afterwards).</p>
    </div>
  );
}
