"use client";

import { useState } from "react";
import { Icon } from "./parts";

type Result = { ok: boolean; error?: string };

/**
 * A call's links, the same in the call's Call details and on the admin request page: the
 * applicant's link (copy, or email it), and the team link for other team members (create, copy,
 * make a new one, which turns the old one off).
 */
export function CallLinks({ inviteUrl, applicantEmail, emailInvite, teamLinkUrl, newTeamLink }: {
  inviteUrl: string;
  applicantEmail?: string;
  emailInvite?: () => Promise<Result>;
  teamLinkUrl: string | null;
  newTeamLink: () => Promise<{ ok: true; url: string } | { ok: false; error: string }>;
}) {
  const [teamLink, setTeamLink] = useState(teamLinkUrl);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [replacing, setReplacing] = useState(false);

  async function act(work: () => Promise<Result>, done: string) {
    setBusy(true);
    const result = await work().catch(() => ({ ok: false, error: undefined }));
    setBusy(false);
    setSaid(result.ok ? { ok: true, text: done } : { ok: false, text: result.error ?? "That didn't work. Try again." });
  }
  const copy = (text: string, done: string) => act(async () => {
    await navigator.clipboard.writeText(text);
    return { ok: true };
  }, done);
  const makeTeamLink = (done: string) => act(async () => {
    setReplacing(false);
    const result = await newTeamLink();
    if (!result.ok) return { ok: false, error: result.error };
    setTeamLink(result.url);
    return { ok: true };
  }, done);

  return (
    <div className="space-y-6">
      <div className="space-y-2.5">
        <label htmlFor="invite-link" className="block text-sm font-semibold">The applicant&apos;s link</label>
        <input id="invite-link" readOnly value={inviteUrl} onFocus={(e) => e.target.select()} className="input-base text-sm" />
        <div className="flex flex-wrap gap-2">
          <button type="button" className="call-link-btn" disabled={busy} onClick={() => void copy(inviteUrl, "Link copied.")}>
            <Icon name="copy" className="size-5 shrink-0" /> Copy link
          </button>
          {emailInvite && applicantEmail && (
            <button type="button" className="call-link-btn" disabled={busy} onClick={() => void act(emailInvite, `Emailed to ${applicantEmail}.`)}>
              <Icon name="mail" className="size-5 shrink-0" /> <span className="min-w-0 break-all py-1">Email it to {applicantEmail}</span>
            </button>
          )}
        </div>
        <p className="call-muted text-sm">They wait until you let them in. The link stops working when you end the call.</p>
      </div>

      <div className="space-y-2.5">
        <h3 className="text-sm font-semibold">Invite team members</h3>
        {teamLink ? (
          <>
            <label htmlFor="team-link" className="block text-sm font-semibold">Team link</label>
            <input id="team-link" readOnly value={teamLink} onFocus={(e) => e.target.select()} className="input-base text-sm" />
            <div className="flex flex-wrap gap-2">
              <button type="button" className="call-link-btn" disabled={busy} onClick={() => void copy(teamLink, "Team link copied.")}>
                <Icon name="copy" className="size-5 shrink-0" /> Copy team link
              </button>
              {!replacing && <button type="button" className="call-link-btn" disabled={busy} onClick={() => setReplacing(true)}>Make a new link</button>}
            </div>
            {replacing && (
              <div className="space-y-2 rounded-xl bg-pollen-tint p-3">
                <p className="text-sm font-semibold text-warn">The old link will stop working.</p>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="call-link-btn" disabled={busy} onClick={() => void makeTeamLink("New team link made. The old one no longer works.")}>Yes, make a new link</button>
                  <button type="button" className="call-link-btn" disabled={busy} onClick={() => setReplacing(false)}>Cancel</button>
                </div>
              </div>
            )}
          </>
        ) : (
          <button type="button" className="call-link-btn" disabled={busy} onClick={() => void makeTeamLink("Team link made.")}>Create a team link</button>
        )}
        <p className="call-muted text-sm">Send it to other team members. They ask to join and you let them in. It works only for this interview and stops when you end the call.</p>
      </div>

      <p role="status" className={`text-sm font-semibold ${said?.ok === false ? "text-danger" : "text-leaf-dark"}`}>{said?.text}</p>
    </div>
  );
}
