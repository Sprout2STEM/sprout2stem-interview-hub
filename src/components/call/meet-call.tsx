"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { CallLinks } from "./call-links";
import { CAMERA } from "./camera";
import { CallSettings } from "./call-settings";
import { InterviewPanel, type InterviewTools } from "./interview-panel";
import { CallButton, Icon, PanelButton, VideoTile } from "./parts";
import { SproutMark } from "@/components/brand";
import { MotionToggle } from "@/components/sea/motion-toggle";
import { CHAT_MAX, splitLinks, type ChatMessage } from "@/lib/call/chat";
import { playChime } from "@/lib/call/chime";
import { gridColumns } from "@/lib/call/layout";
import { ReactionButton, ReactionLayer, useTileFlip, type FloatItem } from "./call-physics";
import type { Reaction } from "@/lib/call/reactions";
import { SHORTCUTS, shortcutFor } from "@/lib/call/shortcuts";
import { handOrder, stage, type View } from "@/lib/call/stage";
import { CallSession, type CallMeta, type CallPerson, type GoneReason, type RemoteTile } from "@/lib/call/session";

/** What only the team can do; the applicant's and guests' pages leave it out. */
export interface TeamTools {
  backHref: string;
  /** "Back to the request" or "Back to Meetings". */
  backLabel?: string;
  admit: (person: string, admit: boolean) => Promise<{ ok: boolean; error?: string }>;
  endCall: () => Promise<void>;
  /** Interviews: the applicant's link, the backup Meet link and team links. */
  inviteUrl?: string;
  applicantEmail?: string;
  setBackup?: (url: string) => Promise<{ ok: boolean; error?: string }>;
  emailInvite?: () => Promise<{ ok: boolean; error?: string }>;
  /** The link other team members use to ask to join; null until one is made. */
  teamLinkUrl?: string | null;
  newTeamLink?: () => Promise<{ ok: true; url: string } | { ok: false; error: string }>;
  /** Meetings: the meeting's own link. */
  meetingUrl?: string;
  lock: (locked: boolean) => Promise<{ ok: boolean; error?: string }>;
  muteAll: (except: string) => Promise<{ ok: boolean; error?: string }>;
  remove: (person: string) => Promise<{ ok: boolean; error?: string }>;
  /** Interviews: the questions, notes and scorecard beside the video. */
  interview?: InterviewTools;
}

type Panel = "info" | "people" | "chat" | "settings" | "interview";
const PANEL_TITLES: Record<Panel, string> = { info: "Call details", people: "People", chat: "Chat", settings: "Settings", interview: "Interview" };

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
const canPopOut = () => typeof document !== "undefined" && "pictureInPictureEnabled" in document && document.pictureInPictureEnabled;
const voice = (clean: boolean): MediaTrackConstraints & Record<string, unknown> =>
  ({ echoCancellation: true, noiseSuppression: clean, autoGainControl: clean, voiceIsolation: clean });

/** A full-screen message: waiting, refused, ended, left. */
export function CallMessage({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <main id="main" className="call-stage call-stage-clear fixed inset-0 z-40 flex flex-col items-center justify-center gap-4 overflow-y-auto px-6 py-10 text-center">
      <SproutMark className="size-10" />
      <h1 className="max-w-xl text-[2.2rem] leading-tight sm:text-[2.6rem]">{title}</h1>
      {children}
      <MotionToggle />
    </main>
  );
}

const pill = "btn btn-primary";
const quietPill = "call-quiet-btn inline-flex min-h-11 items-center justify-center  px-6 font-semibold no-underline disabled:opacity-50";
const menuItem = "flex min-h-11 w-full items-center gap-3 px-4 text-left hover:bg-raised";

function BackupLink({ url, children }: { url: string; children: ReactNode }) {
  return <a href={url} target="_blank" rel="noopener noreferrer" className="call-chat-link font-semibold underline">{children}</a>;
}

// ───────────── The call ─────────────

/** A Hub call (interview or meeting): the waiting room, then the top bar, video tiles, the control bar and the side panels. */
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
  // Once opened, the interview panel stays mounted (hidden) so its notes, timers and scorecard are
  // still there after a look at the chat.
  const [interviewOpened, setInterviewOpened] = useState(false);
  const [menu, setMenu] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  // Chat: the messages since you joined, and how many arrived while the chat was closed.
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [unread, setUnread] = useState(0);
  // Reactions floating up, and the grid whose tiles slide to their new places.
  const [floats, setFloats] = useState<FloatItem[]>([]);
  // Hands, the layout (grid, speaker, a pin), the speaker output, noise cleanup and blur.
  const [hand, setHand] = useState(false);
  const [view, setView] = useState<View>("grid");
  const [pinned, setPinned] = useState<string | null>(null);
  const [lastSpeaker, setLastSpeaker] = useState<string | null>(null);
  const [sinkId, setSinkId] = useState<string | null>(null);
  const [noise, setNoise] = useState(true);
  const [blur, setBlur] = useState(false);
  const [blurBusy, setBlurBusy] = useState(false);
  // Your own tile's picture: a fresh stream object when a device changes, so it redraws.
  const [selfStream, setSelfStream] = useState(stream);
  const tilesRef = useRef<HTMLDivElement>(null);
  const panelNow = useRef<Panel | null>(null);
  const clock = useClock();
  const wide = useWide();
  useTileFlip(tilesRef, `${tiles.map((t) => t.id).join(",")}|${wide}|${!!screen}|${pinned}|${view}`);
  useEffect(() => {
    panelNow.current = panel;
  }, [panel]);

  const session = useRef<CallSession | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const menuArea = useRef<HTMLDivElement>(null);
  const onPage = useRef(false);
  const screenRef = useRef<MediaStream | null>(null);
  const blurRef = useRef<{ track: MediaStreamTrack; stop: () => void; setSource: (t: MediaStreamTrack) => void } | null>(null);
  const rawCamera = useRef<MediaStreamTrack | null>(stream.getVideoTracks()[0] ?? null);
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
        blurRef.current?.stop();
      },
      onChat: (message) => {
        setMessages((all) => [...all, message].slice(-200));
        if (panelNow.current !== "chat") setUnread((n) => n + 1);
      },
      onReaction: ({ from, name, reaction }) => {
        setFloats((all) => [...all, { id: `${from}-${Date.now()}-${Math.random()}`, reaction, name }].slice(-24));
      },
      onMuted: () => {
        chosen.current = { ...chosen.current, audio: false };
        setAudio(false);
        s.setMedia(false, chosen.current.video);
        setNotice("The team muted everyone. Turn your microphone back on when you want to speak.");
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
        blurRef.current?.stop();
        rawCamera.current?.stop();
      }, 0);
    };
  }, [callId, person, secret, stream]);

  const react = (reaction: Reaction) => {
    session.current?.sendReaction(reaction);
    setFloats((all) => [...all, { id: `me-${Date.now()}`, reaction, name: "You" }].slice(-24));
  };
  const dropFloat = useCallback((id: string) => setFloats((all) => all.filter((f) => f.id !== id)), []);
  const choose = (next: { audio: boolean; video: boolean }) => {
    chosen.current = next;
    setAudio(next.audio);
    setVideo(next.video);
    session.current?.setMedia(next.audio, next.video);
  };
  const raise = (up: boolean) => {
    setHand(up);
    session.current?.setHand(up);
  };

  // Escape closes the menu first, then the panel; a click elsewhere closes the menu; the shortcuts.
  const keys = useRef({ audio, video, hand, choose, raise, hasAudio: false, hasVideo: false });
  useEffect(() => {
    keys.current = { audio, video, hand, choose, raise, hasAudio: stream.getAudioTracks().length > 0, hasVideo: stream.getVideoTracks().length > 0 };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = keys.current;
      const shortcut = shortcutFor(e);
      if (shortcut) {
        e.preventDefault();
        if (shortcut === "mic" && k.hasAudio) k.choose({ audio: !k.audio, video: k.video });
        if (shortcut === "camera" && k.hasVideo) k.choose({ audio: k.audio, video: !k.video });
        if (shortcut === "hand") k.raise(!k.hand);
        return;
      }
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

  // A soft chime when someone new starts waiting to be let in (the team only).
  const waitingCount = team ? meta?.people.filter((p) => p.state === "waiting").length ?? 0 : 0;
  const seenWaiting = useRef(0);
  useEffect(() => {
    if (waitingCount > seenWaiting.current) playChime();
    seenWaiting.current = waitingCount;
  }, [waitingCount]);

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

  // ───────────── Devices, noise cleanup, blur ─────────────

  const refreshSelf = () => setSelfStream(new MediaStream(stream.getTracks()));
  async function switchCamera(deviceId: string): Promise<string | null> {
    try {
      const got = await navigator.mediaDevices.getUserMedia({ video: { ...CAMERA, deviceId: { exact: deviceId } } });
      const track = got.getVideoTracks()[0];
      if (!track) return "That camera didn't start.";
      const before = rawCamera.current;
      rawCamera.current = track;
      if (blurRef.current) {
        blurRef.current.setSource(track);
        before?.stop();
      } else await session.current?.useTrack(track);
      refreshSelf();
      return null;
    } catch {
      return "That camera didn't start. It may be in use by another app.";
    }
  }
  async function switchMic(deviceId: string): Promise<string | null> {
    try {
      const got = await navigator.mediaDevices.getUserMedia({ audio: { ...voice(noise), deviceId: { exact: deviceId } } });
      const track = got.getAudioTracks()[0];
      if (!track) return "That microphone didn't start.";
      await session.current?.useTrack(track);
      refreshSelf();
      return null;
    } catch {
      return "That microphone didn't start. It may be in use by another app.";
    }
  }
  function cleanNoise(on: boolean) {
    setNoise(on);
    for (const t of stream.getAudioTracks()) void t.applyConstraints(voice(on)).catch(() => {});
  }
  async function toggleBlur(on: boolean): Promise<string | null> {
    if (!on) {
      setBlur(false);
      const b = blurRef.current;
      blurRef.current = null;
      const cam = rawCamera.current;
      if (cam && cam.readyState === "live") await session.current?.useTrack(cam, { keepOld: false });
      b?.stop();
      refreshSelf();
      return null;
    }
    const cam = rawCamera.current;
    if (!cam || cam.readyState !== "live") return "Turn your camera on first.";
    setBlurBusy(true);
    try {
      const { startBlur } = await import("@/lib/call/blur");
      const b = await startBlur(cam);
      blurRef.current = b;
      await session.current?.useTrack(b.track, { keepOld: true });
      setBlur(true);
      refreshSelf();
      return null;
    } catch {
      return "Background blur couldn't start on this device.";
    } finally {
      setBlurBusy(false);
    }
  }

  function leave() {
    session.current?.stop();
    stopTracks(stream);
    stopTracks(screenRef.current);
    blurRef.current?.stop();
    rawCamera.current?.stop();
    setGone("left");
  }

  async function endForEveryone() {
    if (!confirmEnd) return setConfirmEnd(true);
    await team?.endCall();
    leave();
    setGone("ended");
  }

  async function sendChat(text: string): Promise<string | null> {
    const clean = text.trim();
    if (!clean) return null;
    const result = await session.current?.sendChat(clean);
    if (result === "ok") {
      setMessages((all) => [...all, { id: `mine-${Date.now()}`, from: person, name: myName, text: clean, at: Date.now(), mine: true }].slice(-200));
      return null;
    }
    return result === "slow" ? "You're sending messages quickly. Wait a moment and try again." : "Couldn't send that. Try again.";
  }

  async function answer(p: CallPerson, admit: boolean) {
    const result = await team?.admit(p.id, admit);
    setNotice(result && !result.ok ? result.error ?? "That didn't work. Try again." : null);
  }
  async function teamDo(run: (() => Promise<{ ok: boolean; error?: string }>) | undefined, done?: string) {
    if (!run) return;
    const result = await run().catch(() => ({ ok: false, error: "Couldn't reach the Hub. Try again." }));
    setNotice(result.ok ? done ?? null : result.error ?? "That didn't work. Try again.");
  }

  async function popOut() {
    setMenu(false);
    try {
      if (document.pictureInPictureElement) return void (await document.exitPictureInPicture());
      const id = layout?.main ?? tiles[0]?.id;
      const el = root.current?.querySelector<HTMLVideoElement>(id && id !== "self" ? `[data-tile="${id}"] video` : "[data-tile] video");
      await el?.requestPictureInPicture();
    } catch {
      setNotice("This browser couldn't pop the video out.");
    }
  }

  // ───────────── Not in the call ─────────────

  if (gone) {
    const heading = { ended: "This call has ended.", denied: "The team didn't let you in.", removed: "You're no longer in this call.", left: "You left the call." }[gone];
    return (
      <CallMessage title={heading}>
        {gone === "ended" && !team && <p className="max-w-md text-ink-2">Thank you for joining us. You can close this page.</p>}
        {gone === "denied" && <p className="max-w-md text-ink-2">If you think that&apos;s a mistake, reply to the email your link came in.</p>}
        {gone === "removed" && <p className="max-w-md text-ink-2">The team may have removed you, or the call is open in another window or on another device.</p>}
        <div className="mt-2 flex flex-wrap justify-center gap-3">
          {(gone === "left" || gone === "removed") && <button type="button" className={pill} onClick={() => window.location.reload()}>Rejoin</button>}
          {team && <a href={team.backHref} className={gone === "ended" ? pill : quietPill}>{team.backLabel ?? "Back to the request"}</a>}
        </div>
      </CallMessage>
    );
  }

  if (!team && meta?.state !== "admitted") {
    return (
      <CallMessage title="Asking to be let in…">
        <p className="max-w-md text-ink-2" role="status">You&apos;ll join the call when someone from the team lets you in.</p>
        <div className="aspect-video w-full max-w-sm">
          <VideoTile name={myName} stream={selfStream} self mirrored audio={audio} video={video} />
        </div>
        {meta?.backup && <p className="text-ink-2">Trouble joining? <BackupLink url={meta.backup}>Use Google Meet instead</BackupLink></p>}
        <button type="button" className={quietPill} onClick={leave}>Cancel</button>
      </CallMessage>
    );
  }

  // ───────────── In the call ─────────────

  const waiting = meta?.people.filter((p) => p.state === "waiting") ?? [];
  const inCall = meta?.people.filter((p) => p.state === "admitted") ?? [];
  const handOf = (id: string) => (id === person ? (hand ? 0 : null) : tiles.find((t) => t.id === id)?.hand ?? null);
  const peopleInOrder = handOrder(inCall.map((p) => ({ ...p, hand: handOf(p.id) })));
  const count = tiles.length + 1;
  const columns = gridColumns(count, wide);
  const stuck = tiles.some((t) => t.stuck);
  const layout = stage({ ids: ["self", ...tiles.map((t) => t.id)], pinned, view, lastSpeaker, presenting: tiles.find((t) => t.screen)?.id ?? null });
  const locked = meta?.locked === true;
  const isInterview = (meta?.callKind ?? "interview") === "interview";
  const hands = tiles.filter((t) => t.hand !== null).length + (hand ? 1 : 0);
  const open = (p: Panel) => {
    setPanel((now) => (now === p ? null : p));
    if (p === "interview") setInterviewOpened(true);
    if (p === "chat") setUnread(0);
  };
  const pin = (id: string) => setPinned((now) => (now === id ? null : id));

  const tileFor = (id: string, small = false) => {
    if (id === "self") {
      return (
        <VideoTile tileId="self" name={myName} stream={screen ?? selfStream} self mirrored={!screen} audio={audio} video={screen ? true : video} screen={!!screen}
          big={count === 1} small={small} hand={hand} pinned={pinned === "self"} onPin={count > 1 ? () => pin("self") : undefined}
          onSpeaking={(on) => on && setLastSpeaker("self")} />
      );
    }
    const t = tiles.find((x) => x.id === id)!;
    return (
      <div data-tile={t.id} className="h-full min-h-0 min-w-0">
        <VideoTile name={t.name} stream={t.stream} audio={t.audio} video={t.video} screen={t.screen} connecting={t.connecting} small={small}
          hand={t.hand !== null} bars={t.bars} pinned={pinned === t.id} onPin={() => pin(t.id)} sinkId={sinkId}
          onSpeaking={(on) => on && setLastSpeaker(t.id)} />
      </div>
    );
  };

  return (
    <div ref={root} data-sea-off className="call-stage fixed inset-0 z-40 flex flex-col">
      <h1 className="sr-only">{title}</h1>
      <header className="flex shrink-0 items-center justify-between gap-3 px-4 pt-3 pb-1">
        <div className="flex min-w-0 items-center gap-3">
          <SproutMark className="size-8" />
          <span className="font-pixel text-[1.25rem] leading-none text-ink max-sm:hidden">Sprout2STEM</span>
          <span aria-hidden="true" className="h-5 w-px bg-line max-sm:hidden" />
          <span className="truncate text-sm font-semibold text-ink-2">{title}</span>
        </div>
        <div className="flex shrink-0 items-center gap-2 text-xs font-semibold text-ink-2">
          {locked && <span className="call-chip inline-flex items-center gap-1.5 whitespace-nowrap" data-locked><Icon name="lock" className="size-3.5" /> Room locked</span>}
          <span className="call-chip whitespace-nowrap">{clock}</span>
          <span className="call-chip inline-flex items-center gap-1.5 whitespace-nowrap max-sm:hidden"><Icon name="lock" className="size-3.5" /> Private · not recorded</span>
        </div>
      </header>

      <main id="main" className="relative flex min-h-0 flex-1 gap-3 p-3 pb-0">
        <div ref={tilesRef} data-testid="tiles" data-layout={layout ? "stage" : "grid"} className="flex min-h-0 min-w-0 flex-1">
          {layout ? (
            <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 md:flex-row">
              <div className="min-h-0 min-w-0 flex-1" data-stage-main={layout.main}>{tileFor(layout.main)}</div>
              <div className="call-strip flex shrink-0 gap-3 overflow-auto max-md:h-28 md:w-56 md:flex-col">
                {layout.strip.map((id) => <div key={id} className="aspect-video shrink-0 max-md:h-full md:w-full">{tileFor(id, true)}</div>)}
              </div>
            </div>
          ) : (
            <div className={`grid min-h-0 min-w-0 flex-1 auto-rows-fr gap-3 ${columns === 2 ? "grid-cols-2" : "grid-cols-1"}`}>
              {tileFor("self")}
              {tiles.map((t, i) => (
                <div key={t.id} className={count === 3 && i === 1 && columns === 2 ? "col-span-2 mx-auto h-full min-h-0 w-1/2" : "min-h-0 min-w-0"}>
                  {tileFor(t.id)}
                </div>
              ))}
            </div>
          )}
        </div>

        <ReactionLayer items={floats} onDone={dropFloat} />
        <div className="pointer-events-none absolute inset-x-3 top-5 z-10 flex flex-col items-center gap-2" aria-live="polite">
          {waiting.map((p) => (
            <div key={p.id} className="call-knock knocking pointer-events-auto flex flex-wrap items-center justify-center gap-3 px-4 py-2.5">
              <span className="font-semibold">{p.name}{p.kind === "guest" && isInterview ? " (team)" : ""} wants to join</span>
              <button type="button" onClick={() => void answer(p, true)} className="btn btn-primary">Admit</button>
              <button type="button" onClick={() => void answer(p, false)} className="call-quiet-btn min-h-9 px-4 font-semibold">Deny</button>
            </div>
          ))}
          {notice && (
            <p role="alert" className="call-knock pointer-events-auto flex items-center gap-3 px-4 py-1.5 text-sm font-semibold">
              {notice}
              <button type="button" aria-label="Dismiss" onClick={() => setNotice(null)} className="call-quiet-btn inline-flex size-7 items-center justify-center "><Icon name="close" className="size-4" /></button>
            </p>
          )}
          {stuck && (
            <p className="call-knock pointer-events-auto max-w-lg px-4 py-2 text-center text-sm">
              The video is having trouble connecting.{" "}
              {meta?.backup ? <BackupLink url={meta.backup}>Use Google Meet instead</BackupLink>
                : team?.setBackup ? "Add a backup Google Meet link under Call details." : "Stay here: the team can send you another link."}
            </p>
          )}
        </div>

        {(panel || interviewOpened) && (
          <aside hidden={!panel} aria-label={panel ? PANEL_TITLES[panel] : undefined}
            className="call-panel absolute inset-3 bottom-0 z-20 flex min-h-0 flex-col overflow-hidden md:static md:inset-auto md:w-[380px] md:shrink-0">
            <div className="flex shrink-0 items-center justify-between px-4 pt-3 pb-1">
              <h2 className="text-[1.5rem]">{panel && PANEL_TITLES[panel]}</h2>
              <button type="button" aria-label="Close panel" onClick={() => setPanel(null)} className="call-quiet-btn inline-flex size-10 items-center justify-center ">
                <Icon name="close" className="size-5" />
              </button>
            </div>
            {team?.interview && interviewOpened && (
              <div hidden={panel !== "interview"} className="flex min-h-0 flex-1 flex-col"><InterviewPanel tools={team.interview} myName={myName} /></div>
            )}
            {!panel || panel === "interview" ? null
              : panel === "chat" ? <ChatPanel messages={messages} onSend={sendChat} />
              : panel === "settings" ? (
                <CallSettings stream={selfStream} sinkId={sinkId} onCamera={switchCamera} onMic={switchMic} onSpeaker={setSinkId}
                  noise={noise} onNoise={cleanNoise} blur={blur} blurBusy={blurBusy}
                  onBlur={stream.getVideoTracks().length > 0 || blur ? toggleBlur : null} />
              )
              : (
            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4 pt-2">
              {panel === "info" ? (
                <>
                  <p className="font-semibold">{title}</p>
                  {team?.meetingUrl ? <MeetingDetails url={team.meetingUrl} />
                    : team ? <TeamDetails team={team} backup={meta?.backup ?? null} />
                    : <p className="call-muted text-sm">A private call with the Sprout2STEM team. Nothing is recorded.</p>}
                </>
              ) : (
                <>
                  {team && waiting.length > 0 && (
                    <section>
                      <h3 className="call-muted text-sm font-semibold">Waiting to join</h3>
                      <ul className="mt-2 space-y-2">
                        {waiting.map((p) => <li key={p.id}>{p.name}</li>)}
                      </ul>
                    </section>
                  )}
                  <section>
                    <h3 className="call-muted text-sm font-semibold">In the call{hands ? ` · ${hands} hand${hands === 1 ? "" : "s"} raised` : ""}</h3>
                    <ul className="mt-2 space-y-2">
                      {peopleInOrder.map((p) => <PersonRow key={p.id} p={p} me={p.id === person} isInterview={isInterview} pinned={pinned === (p.id === person ? "self" : p.id)}
                        onPin={() => pin(p.id === person ? "self" : p.id)} onRemove={team && p.id !== person ? () => teamDo(() => team.remove(p.id), `${p.name} was removed.`) : undefined} />)}
                    </ul>
                  </section>
                </>
              )}
            </div>
            )}
          </aside>
        )}
      </main>

      <footer className="flex shrink-0 flex-wrap items-center justify-center gap-x-4 gap-y-2 px-4 py-3 md:grid md:grid-cols-[1fr_auto_1fr]">
        <div className="hidden md:block" />

        <div className="call-dock relative flex items-center gap-2.5 px-3 py-2" role="group" aria-label="Call controls" ref={menuArea}>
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
          <CallButton label={hand ? "Lower your hand" : "Raise your hand"} on={hand} onClick={() => raise(!hand)}>
            <Icon name="hand" />
          </CallButton>
          <ReactionButton onReact={react} />
          <CallButton label="More options" on={menu} onClick={() => { setMenu((m) => !m); setConfirmEnd(false); }}>
            <Icon name="more" />
          </CallButton>
          <button type="button" aria-label="Leave call" title="Leave call" onClick={leave}
            className="call-leave inline-flex h-12 w-[4.5rem] shrink-0 items-center justify-center">
            <Icon name="leave" className="size-7" />
          </button>

          {menu && (
            <div className="call-panel absolute right-0 bottom-[4.5rem] z-30 max-h-[70vh] w-72 overflow-y-auto py-1.5">
              <button type="button" className={menuItem} onClick={() => { setView(view === "grid" ? "speaker" : "grid"); setPinned(null); setMenu(false); }}>
                <Icon name={view === "grid" ? "speaker" : "grid"} className="size-5" /> {view === "grid" ? "Speaker view" : "Grid view"}
              </button>
              {canPopOut() && count > 1 && (
                <button type="button" className={menuItem} onClick={() => void popOut()}>
                  <Icon name="pip" className="size-5" /> Pop out video
                </button>
              )}
              <button type="button" className={menuItem}
                onClick={() => {
                  setMenu(false);
                  if (document.fullscreenElement) void document.exitFullscreen();
                  else void root.current?.requestFullscreen?.().catch(() => {});
                }}>
                <Icon name="fullscreen" className="size-5" /> Full screen
              </button>
              <button type="button" className={menuItem} onClick={() => { setMenu(false); open("settings"); }}>
                <Icon name="settings" className="size-5" /> Settings
              </button>
              {team && (
                <>
                  <div aria-hidden="true" className="my-1.5 h-px bg-line" />
                  <button type="button" className={menuItem} onClick={() => { setMenu(false); void teamDo(() => team.lock(!locked), locked ? "The room is open again." : "Room locked: nobody new can ask to join."); }}>
                    <Icon name={locked ? "unlock" : "lock"} className="size-5" /> {locked ? "Unlock the room" : "Lock the room"}
                  </button>
                  <button type="button" className={menuItem} disabled={count < 2} onClick={() => { setMenu(false); void teamDo(() => team.muteAll(person), "Everyone else is muted."); }}>
                    <Icon name="mute-all" className="size-5" /> Mute everyone
                  </button>
                  <button type="button" className={`${menuItem} font-semibold text-danger`} onClick={() => void endForEveryone()}>
                    <Icon name="leave" className="size-5" /> {confirmEnd ? "Yes, end it for everyone" : "End call for everyone"}
                  </button>
                </>
              )}
              <div aria-hidden="true" className="my-1.5 h-px bg-line" />
              <div className="px-4 py-2 text-sm">
                <p className="call-muted flex items-center gap-2 font-semibold"><Icon name="keyboard" className="size-4" /> Keyboard shortcuts</p>
                <dl className="mt-1.5 space-y-1">
                  {SHORTCUTS.map((s) => (
                    <div key={s.keys} className="flex justify-between gap-3"><dt className="call-muted">{s.what}</dt><dd className="font-mono text-xs whitespace-nowrap">{s.keys}</dd></div>
                  ))}
                </dl>
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-1">
          {team?.interview && isInterview && (
            <PanelButton label="Interview" active={panel === "interview"} onClick={() => open("interview")}><Icon name="notes" /></PanelButton>
          )}
          <PanelButton label="Call details" active={panel === "info"} onClick={() => open("info")}><Icon name="info" /></PanelButton>
          <PanelButton label="People" active={panel === "people"} count={inCall.length + (team ? waiting.length : 0)} onClick={() => open("people")}><Icon name="people" /></PanelButton>
          <PanelButton label="Chat" active={panel === "chat"} count={unread} onClick={() => open("chat")}><Icon name="chat" /></PanelButton>
        </div>
      </footer>
    </div>
  );
}

/** One person in the People panel: their name, a raised hand, Pin, and (for the team) Remove after a confirm. */
function PersonRow({ p, me, isInterview, pinned, onPin, onRemove }: {
  p: CallPerson & { hand: number | null }; me: boolean; isInterview: boolean; pinned: boolean; onPin: () => void; onRemove?: () => Promise<void>;
}) {
  const [sure, setSure] = useState(false);
  return (
    <li className="flex items-center gap-2">
      <span className="min-w-0 flex-1 truncate">
        {p.hand !== null && <Icon name="hand" className="call-hand-inline mr-1.5 inline size-4 align-[-2px]" />}
        {p.name}{me ? " (you)" : ""}
        <span className="call-muted ml-2 text-xs">{p.kind === "applicant" ? "Applicant" : p.kind === "team" ? "Team" : isInterview ? "Team (invited)" : "Guest"}</span>
      </span>
      <button type="button" onClick={onPin} aria-pressed={pinned} aria-label={pinned ? `Unpin ${p.name}` : `Pin ${p.name}`}
        className={`inline-flex size-8 items-center justify-center ${pinned ? "call-panel-btn-on" : "call-panel-btn"}`}><Icon name="pin" className="size-4" /></button>
      {onRemove && (
        <button type="button" onClick={() => (sure ? void onRemove() : setSure(true))} onBlur={() => setSure(false)}
          aria-label={sure ? `Yes, remove ${p.name}` : `Remove ${p.name}`}
          className={`inline-flex h-8 items-center justify-center px-2.5 text-xs font-semibold ${sure ? "call-remove-sure" : "call-panel-btn"}`}>
          {sure ? "Remove?" : <Icon name="remove" className="size-4" />}
        </button>
      )}
    </li>
  );
}

/** A meeting's "Call details": its link to share. */
function MeetingDetails({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <section className="space-y-2.5">
      <h3 className="text-sm font-semibold">Meeting link</h3>
      <p className="call-link-box break-all px-3 py-2 font-mono text-sm">{url}</p>
      <button type="button" className="call-link-btn inline-flex items-center gap-2"
        onClick={() => void navigator.clipboard?.writeText(url).then(() => setCopied(true)).catch(() => {})}>
        <Icon name="copy" className="size-4" /> {copied ? "Copied" : "Copy link"}
      </button>
      <p className="call-muted text-sm">Anyone with the link can ask to join; someone from the team lets them in. Up to 4 people at once.</p>
    </section>
  );
}

/** An interview's side of "Call details": the call's links, and the backup Google Meet link. */
function TeamDetails({ team, backup }: { team: TeamTools; backup: string | null }) {
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const [url, setUrl] = useState(backup ?? "");
  const [busy, setBusy] = useState(false);
  if (!team.inviteUrl || !team.setBackup || !team.emailInvite || !team.newTeamLink) return null;
  const setBackup = team.setBackup;

  async function saveBackup() {
    setBusy(true);
    const result = await setBackup(url).catch(() => ({ ok: false, error: undefined }));
    setBusy(false);
    setSaid(result.ok ? { ok: true, text: url.trim() ? "Backup link saved." : "Backup link removed." } : { ok: false, text: result.error ?? "That didn't work. Try again." });
  }

  return (
    <>
      <CallLinks inviteUrl={team.inviteUrl} applicantEmail={team.applicantEmail ?? ""} emailInvite={team.emailInvite}
        teamLinkUrl={team.teamLinkUrl ?? null} newTeamLink={team.newTeamLink} />
      <form className="space-y-2.5" onSubmit={(e) => { e.preventDefault(); void saveBackup(); }}>
        <label htmlFor="backup-link" className="block text-sm font-semibold">Backup Google Meet link (optional)</label>
        <input id="backup-link" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://meet.google.com/…" inputMode="url" className="input-base text-sm" />
        <button type="submit" className="call-link-btn" disabled={busy}>Save backup link</button>
        <p className="call-muted text-sm">For networks that block direct video. The applicant sees it while waiting, or if the video can&apos;t connect.</p>
        <p role="status" className={`text-sm font-semibold ${said?.ok === false ? "text-danger" : "text-leaf-dark"}`}>{said?.text}</p>
      </form>
    </>
  );
}

const chatTime = (at: number) => new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(at);

/** The chat: messages since you joined (newest at the bottom), and a box that sends to everyone. */
function ChatPanel({ messages, onSend }: { messages: ChatMessage[]; onSend: (text: string) => Promise<string | null> }) {
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  // Messages already here when the chat opened stay still; new ones rise into place (globals.css .chat-rise).
  const [already] = useState(() => new Set(messages.map((m) => m.id)));
  // A block body on purpose: newer browsers return a promise from scrollIntoView, which React would take for a clean-up function.
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [messages.length]);

  async function send() {
    if (!text.trim() || sending) return;
    setSending(true);
    const failed = await onSend(text);
    setSending(false);
    setProblem(failed);
    if (!failed) setText("");
  }

  return (
    <div className="call-chat flex min-h-0 flex-1 flex-col">
      <div role="log" aria-label="Messages" className="min-h-0 flex-1 overflow-y-auto px-4 py-2">
      <ol className="space-y-3">
        {messages.length === 0 && <li className="call-muted text-sm">No messages yet. Only people in the call see messages, and they aren&apos;t saved.</li>}
        {messages.map((m) => (
          <li key={m.id} className={`text-[0.95rem] ${already.has(m.id) ? "" : "chat-rise"}`}>
            <p className="flex items-baseline gap-2">
              <span className="call-chat-name font-semibold">{m.name}{m.mine ? " (you)" : ""}</span>
              <span className="call-muted text-xs">{chatTime(m.at)}</span>
            </p>
            <p className="break-words whitespace-pre-wrap">
              {splitLinks(m.text).map((part, i) => part.href
                ? <a key={i} href={part.href} target="_blank" rel="noopener noreferrer nofollow" className="call-chat-link underline">{part.text}</a>
                : <span key={i}>{part.text}</span>)}
            </p>
          </li>
        ))}
      </ol>
      <div ref={end} />
      </div>
      <form className="shrink-0 border-t border-current/10 p-3" onSubmit={(e) => { e.preventDefault(); void send(); }}>
        {messages.length > 0 && <p className="call-muted mb-2 text-xs">Only people in the call see messages, and they aren&apos;t saved.</p>}
        {problem && <p role="alert" className="call-chat-problem mb-2 text-sm font-semibold">{problem}</p>}
        <div className="flex items-end gap-2">
          <label htmlFor="chat-text" className="sr-only">Send a message to everyone</label>
          <textarea id="chat-text" rows={1} maxLength={CHAT_MAX} value={text} placeholder="Send a message to everyone"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void send();
              }
            }}
            className="call-chat-input max-h-32 min-h-11 flex-1 resize-none px-3.5 py-2.5 text-[0.95rem]" />
          <button type="submit" aria-label="Send" title="Send" disabled={sending || !text.trim()} className="call-chat-send inline-flex size-11 shrink-0 items-center justify-center disabled:opacity-50">
            <Icon name="send" className="size-5" />
          </button>
        </div>
      </form>
    </div>
  );
}
