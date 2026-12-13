"use client";

import { useState } from "react";
import { admitAction, emailInviteAction, endCallAction, joinCallAsTeamAction, newTeamLinkAction, setBackupAction } from "../actions";
import { MeetCall } from "@/components/call/meet-call";
import { PreJoin, type JoinChoice } from "@/components/call/pre-join";

/** The team's side: "Ready to join?" (with their name), then the call. */
export function TeamCall({ callId, title, inviteUrl, teamLinkUrl, applicantEmail, backHref }: {
  callId: string; title: string; inviteUrl: string; teamLinkUrl: string | null; applicantEmail: string; backHref: string;
}) {
  const [joined, setJoined] = useState<{ person: string; secret: string; choice: JoinChoice } | null>(null);
  // Kept here so the link survives closing and reopening Call details.
  const [teamLink, setTeamLink] = useState(teamLinkUrl);

  if (!joined) {
    return (
      <PreJoin title={title} askName actionLabel="Join now"
        onJoin={async (choice) => {
          const result = await joinCallAsTeamAction(callId, choice.name).catch(() => ({ ok: false as const, error: "Couldn't reach the Hub. Check your connection and try again." }));
          if (!result.ok) return result.error;
          setJoined({ person: result.person, secret: result.secret, choice });
          return null;
        }} />
    );
  }
  return (
    <MeetCall callId={callId} title={title} person={joined.person} secret={joined.secret} stream={joined.choice.stream} myName={joined.choice.name}
      startAudio={joined.choice.audio} startVideo={joined.choice.video}
      team={{
        inviteUrl, applicantEmail, backHref,
        admit: (person, admit) => admitAction(callId, person, admit),
        endCall: () => endCallAction(callId),
        setBackup: (url) => setBackupAction(callId, url),
        emailInvite: () => emailInviteAction(callId),
        teamLinkUrl: teamLink,
        newTeamLink: async () => {
          const result = await newTeamLinkAction(callId).catch(() => ({ ok: false as const, error: "Couldn't reach the Hub. Check your connection and try again." }));
          if (result.ok) setTeamLink(result.url);
          return result;
        },
      }} />
  );
}
