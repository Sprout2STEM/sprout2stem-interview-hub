"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { CallButton, Icon, PanelButton, VideoTile } from "./parts";
import { gridColumns } from "@/lib/call/layout";
import { CallSession, type CallMeta, type CallPerson, type GoneReason, type RemoteTile } from "@/lib/call/session";

/** What only the team can do; the applicant's page leaves it out. */
export interface TeamTools {
  inviteUrl: string;
  applicantEmail: string;
  backHref: string;
  admit: (person: string, admit: boolean) => Promise<{ ok: boolean; error?: string }>;
  endCall: () => Promise<void>;
  setBackup: (url: string) => Promise<{ ok: boolean; error?: string }>;
  emailInvite: () => Promise<{ ok: boolean; error?: string }>;
  /** The link other team members use to ask to join; null until one is made. */
  teamLinkUrl: string | null;
  newTeamLink: () => Promise<{ ok: true; url: string } | { ok: false; error: string }>;
}

type Panel = "info" | "people";

// ───────────── Small page helpers ─────────────

const everyTenSeconds = (changed: () => void) => {
  const timer = setInterval(changed, 10_000);
  return () => clearInterval(timer);
};
const timeNow = () => new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(new Date());
const useClock = () => useSyncExternalStore(everyTenSeconds, timeNow, () => "");

const WIDE = "(min-width: 768px)";
const onWidth = (changed: () => void) => {
  const query = window.matchMedia(WIDE);
  query.addEventListener("change", changed);
  return () => query.removeEventListener("change", changed);
};
const useWide = () => useSyncExternalStore(onWidth, () => window.matchMedia(WIDE).matches, () => true);

const stopTracks = (stream: MediaStream | null) => stream?.getTracks().forEach((t) => t.stop());

/** A full-screen message: waiting, refused, ended, left. */
export function CallMessage({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <main id="main" className="fixed inset-0 z-40 flex flex-col items-center justify-center gap-4 overflow-y-auto bg-[#202124] px-6 py-10 text-center text-white">
      <h1 className="font-sans text-[1.75rem] font-normal text-white">{title}</h1>
      {children}
    </main>
  );
}

const pill = "inline-flex min-h-11 items-center justify-center rounded-full bg-[#8ab4f8] px-6 font-semibold text-[#202124] no-underline transition-colors hover:bg-[#aecbfa] disabled:opacity-50";
const quietPill = "inline-flex min-h-11 items-center justify-center rounded-full border border-white/40 px-6 font-semibold text-white no-underline transition-colors hover:bg-white/10 disabled:opacity-50";

function BackupLink({ url, children }: { url: string; children: ReactNode }) {
  return <a href={url} target="_blank" rel="noopener noreferrer" className="font-semibold text-[#8ab4f8] underline">{children}</a>;
}

// ───────────── The call ─────────────

/** The Google Meet-style call: the waiting room, then video tiles, the bottom bar and the side panels. */
export function MeetCall({ callId, title, person, secret, stream, myName, startAudio, startVideo, team }: {
  callId: string;
  title: string;
  person: string;
  secret: string;
  stream: MediaStream;
  myName: string;
  startAudio: boolean;
  startVideo: boolean;
  team?: TeamTools;
}) {
  const [tiles, setTiles] = useState<RemoteTile[]>([]);
  const [meta, setMeta] = useState<CallMeta | null>(null);
  const [gone, setGone] = useState<GoneReason | "left" | null>(null);
  const [audio, setAudio] = useState(startAudio);
  const [video, setVideo] = useState(startVideo);
  const [screen, setScreen] = useState<MediaStream | null>(null);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [menu, setMenu] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const clock = useClock();
  const wide = useWide();

  const session = useRef<CallSession | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const menuArea = useRef<HTMLDivElement>(null);
  const onPage = useRef(false);
  const screenRef = useRef<MediaStream | null>(null);
  // The mic and camera choice, for handlers that outlive a render (a shared screen ending by itself).
  const chosen = useRef({ audio: startAudio, video: startVideo });

  useEffect(() => {
    onPage.current = true;
    const s = new CallSession({
      callId, person, secret, local: stream, audio: chosen.current.audio, video: chosen.current.video,
      onTiles: setTiles,
      onMeta: setMeta,
      onGone: (reason) => {
        setGone(reason);
        stopTracks(stream);
        stopTracks(screenRef.current);
      },
    });
    session.current = s;
    s.start();
    const closing = () => s.leaveOnUnload();
    window.addEventListener("pagehide", closing);
    return () => {
      onPage.current = false;
      window.removeEventListener("pagehide", closing);
      s.stop();
      // Going to another page turns the camera off. (React's development double-run comes straight back.)
      setTimeout(() => {
        if (onPage.current) return;
        stopTracks(stream);
        stopTracks(screenRef.current);
      }, 0);
    };
  }, [callId, person, secret, stream]);

  // Escape closes the menu first, then the panel; a click elsewhere closes the menu.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (menu) setMenu(false);
      else setPanel(null);
    };
    const onPointer = (e: PointerEvent) => {
      if (menu && !menuArea.current?.contains(e.target as Node)) setMenu(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onPointer);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onPointer);
    };
  }, [menu]);

  const choose = (next: { audio: boolean; video: boolean }) => {
    chosen.current = next;
    setAudio(next.audio);
    setVideo(next.video);
    session.current?.setMedia(next.audio, next.video);
  };

  async function stopPresenting() {
    stopTracks(screenRef.current);
    screenRef.current = null;
    setScreen(null);
    await session.current?.present(null);
    session.current?.setMedia(chosen.current.audio, chosen.current.video);
  }

  async function present() {
    if (screenRef.current) return stopPresenting();
    let shared: MediaStream;
    try {
      shared = await navigator.mediaDevices.getDisplayMedia({ video: true });
    } catch {
      return; // they closed the picker
    }
    const track = shared.getVideoTracks()[0];
    if (!track) return;
    screenRef.current = shared;
    setScreen(shared);
    // "Stop sharing" in the browser's own bar ends it too.
    track.addEventListener("ended", () => {
      if (screenRef.current === shared) void stopPresenting();
    });
    await session.current?.present(track);
    session.current?.setMedia(chosen.current.audio, chosen.current.video);
  }

  function leave() {
    session.current?.stop();
    stopTracks(stream);
    stopTracks(screenRef.current);
    setGone("left");
  }

  async function endForEveryone() {
    if (!confirmEnd) return setConfirmEnd(true);
    await team?.endCall();
    leave();
    setGone("ended");
  }

  async function answer(p: CallPerson, admit: boolean) {
    const result = await team?.admit(p.id, admit);
    setNotice(result && !result.ok ? result.error ?? "That didn't work. Try again." : null);
  }

  // ───────────── Not in the call ─────────────

  if (gone) {
    const heading = { ended: "This call has ended.", denied: "The team didn't let you in.", removed: "You're no longer in this call.", left: "You left the call." }[gone];
    return (
      <CallMessage title={heading}>
        {gone === "ended" && !team && <p className="max-w-md text-white/75">Thank you for talking with us. You can close this page.</p>}
        {gone === "denied" && <p className="max-w-md text-white/75">If you think that&apos;s a mistake, reply to the email your link came in.</p>}
        {gone === "removed" && <p className="max-w-md text-white/75">It may be open in another window or on another device.</p>}
        <div className="mt-2 flex flex-wrap justify-center gap-3">
          {(gone === "left" || gone === "removed") && <button type="button" className={pill} onClick={() => window.location.reload()}>Rejoin</button>}
          {team && <a href={team.backHref} className={gone === "ended" ? pill : quietPill}>Back to the request</a>}
        </div>
      </CallMessage>
    );
  }

  if (!team && meta?.state !== "admitted") {
    return (
      <CallMessage title="Asking to be let in…">
        <p className="max-w-md text-white/75" role="status">You&apos;ll join the call when someone from the team lets you in.</p>
        <div className="aspect-video w-full max-w-sm">
          <VideoTile name={myName} stream={stream} self mirrored audio={audio} video={video} />
        </div>
        {meta?.backup && <p className="text-white/75">Trouble joining? <BackupLink url={meta.backup}>Use Google Meet instead</BackupLink></p>}
        <button type="button" className={quietPill} onClick={leave}>Cancel</button>
      </CallMessage>
    );
  }

  // ───────────── In the call ─────────────

  const waiting = meta?.people.filter((p) => p.state === "waiting") ?? [];
  const inCall = meta?.people.filter((p) => p.state === "admitted") ?? [];
  const count = tiles.length + 1;
  const columns = gridColumns(count, wide);
  const stuck = tiles.some((t) => t.stuck);
  const open = (p: Panel) => setPanel((now) => (now === p ? null : p));

  return (
    <div ref={root} className="fixed inset-0 z-40 flex flex-col bg-[#202124] text-white">
      <h1 className="sr-only">{title}</h1>

      <main id="main" className="relative flex min-h-0 flex-1 gap-3 p-3 pb-0">
        <div className={`grid min-h-0 min-w-0 flex-1 auto-rows-fr gap-3 ${columns === 2 ? "grid-cols-2" : "grid-cols-1"}`} data-testid="tiles">
          <VideoTile name={myName} stream={screen ?? stream} self mirrored={!screen} audio={audio} video={screen ? true : video} screen={!!screen} big={count === 1} />
          {tiles.map((t, i) => (
            <div key={t.id} className={count === 3 && i === 1 && columns === 2 ? "col-span-2 mx-auto h-full min-h-0 w-1/2" : "min-h-0 min-w-0"}>
              <VideoTile name={t.name} stream={t.stream} audio={t.audio} video={t.video} screen={t.screen} connecting={t.connecting} />
            </div>
          ))}
        </div>

        <div className="pointer-events-none absolute inset-x-3 top-5 z-10 flex flex-col items-center gap-2" aria-live="polite">
          {waiting.map((p) => (
            <div key={p.id} className="pointer-events-auto flex flex-wrap items-center justify-center gap-3 rounded-2xl bg-white px-4 py-2.5 text-[#202124] shadow-xl">
              <span className="font-semibold">{p.name}{p.kind === "guest" ? " (team)" : ""} wants to join</span>
              <button type="button" onClick={() => void answer(p, true)} className="min-h-9 rounded-full bg-[#1a73e8] px-5 font-semibold text-white hover:bg-[#1765cc]">Admit</button>
              <button type="button" onClick={() => void answer(p, false)} className="min-h-9 rounded-full px-4 font-semibold text-[#1765cc] hover:bg-[#1a73e8]/10">Deny</button>
            </div>
          ))}
          {notice && <p role="alert" className="pointer-events-auto rounded-full bg-[#fce8e6] px-4 py-1.5 text-sm font-semibold text-[#a50e0e]">{notice}</p>}
          {stuck && (
            <p className="pointer-events-auto max-w-lg rounded-2xl bg-black/75 px-4 py-2 text-center text-sm">
              The video is having trouble connecting.{" "}
              {meta?.backup ? <BackupLink url={meta.backup}>Use Google Meet instead</BackupLink>
                : team ? "Add a backup Google Meet link under Call details." : "Stay here: the team can send you another link."}
            </p>
          )}
        </div>

        {panel && (
          <aside aria-label={panel === "info" ? "Call details" : "People"}
            className="absolute inset-3 bottom-0 z-20 flex min-h-0 flex-col overflow-hidden rounded-xl bg-white text-[#202124] shadow-2xl md:static md:inset-auto md:w-[340px] md:shrink-0">
            <div className="flex shrink-0 items-center justify-between px-4 pt-3 pb-1">
              <h2 className="font-sans text-lg text-[#202124]">{panel === "info" ? "Call details" : "People"}</h2>
              <button type="button" aria-label="Close panel" onClick={() => setPanel(null)} className="inline-flex size-10 items-center justify-center rounded-full hover:bg-black/5">
                <Icon name="close" className="size-5" />
              </button>
            </div>
            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4 pt-2">
              {panel === "info" ? (
                <>
                  <p className="font-semibold">{title}</p>
                  {team ? <TeamDetails team={team} backup={meta?.backup ?? null} />
                    : <p className="text-sm text-[#5f6368]">A private call between you and the Sprout2STEM team. Nothing is recorded.</p>}
                </>
              ) : (
                <>
                  {waiting.length > 0 && (
                    <section>
                      <h3 className="text-sm font-semibold text-[#5f6368]">Waiting to join</h3>
                      <ul className="mt-2 space-y-2">
                        {waiting.map((p) => <li key={p.id}>{p.name}</li>)}
                      </ul>
                    </section>
                  )}
                  <section>
                    <h3 className="text-sm font-semibold text-[#5f6368]">In the call</h3>
                    <ul className="mt-2 space-y-2">
                      {inCall.map((p) => (
                        <li key={p.id} className="flex justify-between gap-3">
                          <span>{p.name}{p.id === person ? " (you)" : ""}</span>
                          <span className="text-sm text-[#5f6368]">{p.kind === "applicant" ? "Applicant" : "Team"}</span>
                        </li>
                      ))}
                    </ul>
                  </section>
                </>
              )}
            </div>
          </aside>
        )}
      </main>

      <footer className="flex shrink-0 flex-wrap items-center justify-center gap-x-4 gap-y-2 px-4 py-3 md:grid md:grid-cols-[1fr_auto_1fr]">
        <div className="hidden min-w-0 items-center gap-3 md:flex">
          <span className="whitespace-nowrap">{clock}</span>
          <span aria-hidden="true" className="text-white/40">|</span>
          <span className="truncate font-medium">{title}</span>
        </div>

        <div className="relative flex items-center gap-2.5" role="group" aria-label="Call controls" ref={menuArea}>
          <CallButton label={audio ? "Turn off microphone" : "Turn on microphone"} off={!audio} disabled={stream.getAudioTracks().length === 0} onClick={() => choose({ audio: !audio, video })}>
            <Icon name={audio ? "mic" : "mic-off"} />
          </CallButton>
          <CallButton label={video ? "Turn off camera" : "Turn on camera"} off={!video} disabled={stream.getVideoTracks().length === 0} onClick={() => choose({ audio, video: !video })}>
            <Icon name={video ? "camera" : "camera-off"} />
          </CallButton>
          {/* Phone browsers can't share their screen. */}
          <CallButton label={screen ? "Stop presenting" : "Present your screen"} on={!!screen} onClick={() => void present()} className="max-md:hidden">
            <Icon name="present" />
          </CallButton>
          <CallButton label="More options" on={menu} onClick={() => { setMenu((m) => !m); setConfirmEnd(false); }}>
            <Icon name="more" />
          </CallButton>
          <button type="button" aria-label="Leave call" title="Leave call" onClick={leave}
            className="inline-flex h-12 w-[4.5rem] shrink-0 items-center justify-center rounded-full bg-[#ea4335] text-white transition-colors hover:bg-[#f06055] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8ab4f8]">
            <Icon name="leave" className="size-7" />
          </button>

          {menu && (
            <div className="absolute right-0 bottom-16 z-30 w-64 overflow-hidden rounded-lg bg-[#3c4043] py-1.5 shadow-xl">
              <button type="button" className="flex min-h-11 w-full items-center gap-3 px-4 text-left hover:bg-white/10"
                onClick={() => {
                  setMenu(false);
                  if (document.fullscreenElement) void document.exitFullscreen();
                  else void root.current?.requestFullscreen?.().catch(() => {});
                }}>
                <Icon name="fullscreen" className="size-5" /> Full screen
              </button>
              {team && (
                <button type="button" className="flex min-h-11 w-full items-center gap-3 px-4 text-left font-semibold text-[#f6aea9] hover:bg-white/10" onClick={() => void endForEveryone()}>
                  <Icon name="leave" className="size-5" /> {confirmEnd ? "Yes, end it for everyone" : "End call for everyone"}
                </button>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-1">
          <PanelButton label="Call details" active={panel === "info"} onClick={() => open("info")}><Icon name="info" /></PanelButton>
          <PanelButton label="People" active={panel === "people"} count={inCall.length + waiting.length} onClick={() => open("people")}><Icon name="people" /></PanelButton>
        </div>
      </footer>
    </div>
  );
}

/** The team's side of "Call details": the applicant's link, the team link, and the backup Google Meet link. */
function TeamDetails({ team, backup }: { team: TeamTools; backup: string | null }) {
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const [url, setUrl] = useState(backup ?? "");
  const [busy, setBusy] = useState(false);
  const [replacing, setReplacing] = useState(false);

  async function act(work: () => Promise<{ ok: boolean; error?: string }>, done: string) {
    setBusy(true);
    const result = await work().catch(() => ({ ok: false, error: undefined }));
    setBusy(false);
    setSaid(result.ok ? { ok: true, text: done } : { ok: false, text: result.error ?? "That didn't work. Try again." });
  }
  const copy = () => act(async () => {
    await navigator.clipboard.writeText(team.inviteUrl);
    return { ok: true };
  }, "Link copied.");
  const copyTeam = () => act(async () => {
    await navigator.clipboard.writeText(team.teamLinkUrl ?? "");
    return { ok: true };
  }, "Team link copied.");
  const makeTeamLink = (made: string) => act(async () => {
    setReplacing(false);
    const result = await team.newTeamLink();
    return result.ok ? { ok: true } : { ok: false, error: result.error };
  }, made);
  const button = "flex min-h-11 w-full items-center justify-center gap-2 rounded-full border border-[#747775] px-4 font-semibold text-[#1765cc] hover:bg-[#1a73e8]/10 disabled:opacity-50";

  return (
    <>
      <section className="space-y-2.5">
        <label htmlFor="invite-link" className="block text-sm font-semibold">The applicant&apos;s link</label>
        <input id="invite-link" readOnly value={team.inviteUrl} onFocus={(e) => e.target.select()} className="w-full rounded-md border border-[#747775] bg-[#f1f3f4] px-3 py-2 text-sm" />
        <button type="button" className={button} disabled={busy} onClick={() => void copy()}><Icon name="copy" className="size-5 shrink-0" /> Copy link</button>
        <button type="button" className={button} disabled={busy} onClick={() => void act(team.emailInvite, `Emailed to ${team.applicantEmail}.`)}>
          <Icon name="mail" className="size-5 shrink-0" /> <span className="min-w-0 break-all py-1">Email it to {team.applicantEmail}</span>
        </button>
        <p className="text-sm text-[#5f6368]">They wait until you let them in. The link stops working when you end the call.</p>
      </section>
      <section className="space-y-2.5">
        <h3 className="text-sm font-semibold">Invite team members</h3>
        {team.teamLinkUrl ? (
          <>
            <label htmlFor="team-link" className="block text-sm font-semibold">Team link</label>
            <input id="team-link" readOnly value={team.teamLinkUrl} onFocus={(e) => e.target.select()} className="w-full rounded-md border border-[#747775] bg-[#f1f3f4] px-3 py-2 text-sm" />
            <button type="button" className={button} disabled={busy} onClick={() => void copyTeam()}><Icon name="copy" className="size-5 shrink-0" /> Copy team link</button>
            {replacing ? (
              <div className="space-y-2 rounded-xl bg-[#fef7e0] p-3">
                <p className="text-sm font-semibold text-[#202124]">The old link will stop working.</p>
                <button type="button" className={button} disabled={busy} onClick={() => void makeTeamLink("New team link made. The old one no longer works.")}>Yes, make a new link</button>
                <button type="button" className={button} disabled={busy} onClick={() => setReplacing(false)}>Cancel</button>
              </div>
            ) : (
              <button type="button" className={button} disabled={busy} onClick={() => setReplacing(true)}>Make a new link</button>
            )}
          </>
        ) : (
          <button type="button" className={button} disabled={busy} onClick={() => void makeTeamLink("Team link made.")}>Create a team link</button>
        )}
        <p className="text-sm text-[#5f6368]">Send it to other team members. They ask to join and you let them in. It works only for this interview and stops when you end the call.</p>
      </section>
      <form className="space-y-2.5" onSubmit={(e) => { e.preventDefault(); void act(() => team.setBackup(url), url.trim() ? "Backup link saved." : "Backup link removed."); }}>
        <label htmlFor="backup-link" className="block text-sm font-semibold">Backup Google Meet link (optional)</label>
        <input id="backup-link" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://meet.google.com/…" inputMode="url" className="w-full rounded-md border border-[#747775] bg-white px-3 py-2 text-sm" />
        <button type="submit" className={button} disabled={busy}>Save backup link</button>
        <p className="text-sm text-[#5f6368]">For networks that block direct video. The applicant sees it while waiting, or if the video can&apos;t connect.</p>
      </form>
      <p role="status" className={`text-sm font-semibold ${said?.ok === false ? "text-[#a50e0e]" : "text-[#137333]"}`}>{said?.text}</p>
    </>
  );
}
