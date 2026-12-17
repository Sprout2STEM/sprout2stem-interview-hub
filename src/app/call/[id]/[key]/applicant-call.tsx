"use client";

import { useState } from "react";
import { askToJoinAction } from "../../actions";
import { CallMessage, MeetCall } from "@/components/call/meet-call";
import { PreJoin, type JoinChoice } from "@/components/call/pre-join";

const PROBLEMS = {
  ended: "This call has ended.",
  invalid: "This link doesn't work. Check that you used the whole link, or ask the team for a new one.",
  busy: "Too many tries from this device. Wait a few minutes and try again.",
  locked: "The team has locked the room for a moment. Try again in a minute, or reply to the email your link came in.",
  early: "Your interview hasn't started yet. You can join from 10 minutes before the time in your email.",
  over: "This interview's time is over. If you still need to talk with the team, reply to the email your link came in.",
} as const;

/** The applicant's side: "Ready to join?", "Ask to join", the waiting room, then the call. */
export function ApplicantCall({ callId, inviteKey, name }: { callId: string; inviteKey: string; name: string }) {
  const [joined, setJoined] = useState<{ person: string; secret: string; choice: JoinChoice } | null>(null);
  const [ended, setEnded] = useState(false);

  if (ended) return <CallMessage title="This call has ended." />;
  if (!joined) {
    return (
      <PreJoin title="Your Sprout2STEM interview" name={name} actionLabel="Ask to join"
        onJoin={async (choice) => {
          const result = await askToJoinAction(callId, inviteKey).catch(() => ({ ok: false as const, error: "network" as const }));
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
    <MeetCall callId={callId} title="Interview with Sprout2STEM" person={joined.person} secret={joined.secret} stream={joined.choice.stream}
      myName={name} startAudio={joined.choice.audio} startVideo={joined.choice.video} />
  );
}
