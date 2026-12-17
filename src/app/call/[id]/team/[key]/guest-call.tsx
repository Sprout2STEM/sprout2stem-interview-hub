"use client";

import { useState } from "react";
import { teamAskToJoinAction } from "../../../actions";
import { CallMessage, MeetCall } from "@/components/call/meet-call";
import { PreJoin, type JoinChoice } from "@/components/call/pre-join";

const PROBLEMS = {
  invalid: "This link doesn't work. Ask the person who sent it for a new one.",
  busy: "Too many tries from this device, or the call is full. Wait a few minutes and try again.",
  name: "Enter your name.",
  locked: "The room is locked. Ask someone in the call to unlock it, then try again.",
  over: "This interview's time is over: joining closes 10 minutes after its end.",
} as const;

/** A team member invited by link: "Ready to join?" with their name, "Ask to join", the waiting room, then the call. */
export function GuestCall({ callId, teamKey, title }: { callId: string; teamKey: string; title: string }) {
  const [joined, setJoined] = useState<{ person: string; secret: string; choice: JoinChoice } | null>(null);
  const [ended, setEnded] = useState(false);

  if (ended) return <CallMessage title="This call has ended." />;
  if (!joined) {
    return (
      <PreJoin title={title} askName actionLabel="Ask to join"
        onJoin={async (choice) => {
          const result = await teamAskToJoinAction(callId, teamKey, choice.name).catch(() => ({ ok: false as const, error: "network" as const }));
          if (!result.ok) {
            if (result.error === "ended") {
              choice.stream.getTracks().forEach((t) => t.stop());
              setEnded(true);
              return null;
            }
            return result.error === "network" ? "Couldn't reach the Hub. Check your connection and try again." : PROBLEMS[result.error];
          }
          setJoined({ person: result.person, secret: result.secret, choice });
          return null;
        }} />
    );
  }
  return (
    <MeetCall callId={callId} title={title} person={joined.person} secret={joined.secret} stream={joined.choice.stream}
      myName={joined.choice.name} startAudio={joined.choice.audio} startVideo={joined.choice.video} />
  );
}
