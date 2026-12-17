"use client";

import { useState } from "react";
import { meetingAskToJoinAction } from "@/app/call/actions";
import { CallMessage, MeetCall } from "@/components/call/meet-call";
import { PreJoin, type JoinChoice } from "@/components/call/pre-join";

const PROBLEMS = {
  invalid: "This meeting link doesn't work. Ask the person who sent it for a new one.",
  busy: "Too many people are asking to join, or too many tries from this device. Wait a minute and try again.",
  name: "Enter your name.",
  locked: "The room is locked. Ask someone in the meeting to unlock it, then try again.",
} as const;

/** Someone with a meeting link: "Ready to join?" with the meeting's details, "Ask to join", the waiting room, then the call. */
export function MeetingJoin({ slug, title, when, agenda }: { slug: string; title: string; when: string | null; agenda: string | null }) {
  const [joined, setJoined] = useState<{ callId: string; person: string; secret: string; choice: JoinChoice } | null>(null);
  const [ended, setEnded] = useState(false);

  if (ended) return <CallMessage title="This meeting has ended." />;
  if (!joined) {
    return (
      <PreJoin title={title} askName actionLabel="Ask to join" kicker="Sprout2STEM meeting"
        details={(when || agenda) && (
          <div className="mx-auto mt-3 max-w-sm text-left text-sm text-ink-2 lg:mx-0" data-meeting-details>
            {when && <p className="font-semibold text-ink">{when}</p>}
            {agenda && <p className="mt-1 whitespace-pre-line">{agenda}</p>}
          </div>
        )}
        onJoin={async (choice) => {
          const result = await meetingAskToJoinAction(slug, choice.name).catch(() => ({ ok: false as const, error: "network" as const }));
          if (!result.ok) {
            if (result.error === "ended") {
              choice.stream.getTracks().forEach((t) => t.stop());
              setEnded(true);
              return null;
            }
            return result.error === "network" ? "Couldn't reach the Hub. Check your connection and try again." : PROBLEMS[result.error];
          }
          setJoined({ callId: result.callId, person: result.person, secret: result.secret, choice });
          return null;
        }} />
    );
  }
  return (
    <MeetCall callId={joined.callId} title={title} person={joined.person} secret={joined.secret} stream={joined.choice.stream}
      myName={joined.choice.name} startAudio={joined.choice.audio} startVideo={joined.choice.video} />
  );
}
