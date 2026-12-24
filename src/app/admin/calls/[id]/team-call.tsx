"use client";

import { useState } from "react";
import {
  admitAction, emailInviteAction, endCallAction, joinCallAsTeamAction, lockCallAction, muteAllAction, newTeamLinkAction,
  removeFromCallAction, saveCallNoteAction, setBackupAction,
} from "../actions";
import { MeetCall, type TeamTools } from "@/components/call/meet-call";
import type { InterviewTools } from "@/components/call/interview-panel";
import { PreJoin, type JoinChoice } from "@/components/call/pre-join";

const offline = { ok: false as const, error: "Couldn't reach the Hub. Check your connection and try again." };

/** The team's side of an interview or a meeting: "Ready to join?" (with their name), then the call. */
export function TeamCall({ callId, title, backHref, backLabel, inviteUrl, teamLinkUrl, applicantEmail, meetingUrl, interview }: {
  callId: string; title: string; backHref: string; backLabel: string;
  /** Interviews. */
  inviteUrl?: string; teamLinkUrl?: string | null; applicantEmail?: string; interview?: Omit<InterviewTools, "saveNote">;
  /** Meetings. */
  meetingUrl?: string;
}) {
  const [joined, setJoined] = useState<{ person: string; secret: string; choice: JoinChoice } | null>(null);
  // Kept here so the link survives closing and reopening Call details.
  const [teamLink, setTeamLink] = useState(teamLinkUrl ?? null);

  if (!joined) {
    return (
      <PreJoin title={title} askName actionLabel="Join now" kicker={meetingUrl ? "Sprout2STEM meeting" : "Sprout2STEM interview"}
        onJoin={async (choice) => {
          const result = await joinCallAsTeamAction(callId, choice.name).catch(() => offline);
          if (!result.ok) return result.error;
          setJoined({ person: result.person, secret: result.secret, choice });
          return null;
        }} />
    );
  }
  const team: TeamTools = {
    backHref, backLabel,
    admit: (person, admit) => admitAction(callId, person, admit),
    endCall: () => endCallAction(callId),
    lock: (locked) => lockCallAction(callId, locked),
    muteAll: (except) => muteAllAction(callId, except),
    remove: (person) => removeFromCallAction(callId, person),
    ...(meetingUrl ? { meetingUrl } : {
      inviteUrl, applicantEmail,
      setBackup: (url: string) => setBackupAction(callId, url),
      emailInvite: () => emailInviteAction(callId),
      teamLinkUrl: teamLink,
      newTeamLink: async () => {
        const result = await newTeamLinkAction(callId).catch(() => offline);
        if (result.ok) setTeamLink(result.url);
        return result;
      },
    }),
    interview: interview && { ...interview, saveNote: (author, body) => saveCallNoteAction(interview.requestId, author, body) },
  };
  return (
    <MeetCall callId={callId} title={title} person={joined.person} secret={joined.secret} stream={joined.choice.stream} myName={joined.choice.name}
      startAudio={joined.choice.audio} startVideo={joined.choice.video} team={team} />
  );
}
