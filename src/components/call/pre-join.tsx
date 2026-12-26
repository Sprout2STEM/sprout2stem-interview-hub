"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { CAMERA } from "./camera";
import { CallButton, Icon, VideoTile } from "./parts";
import { SproutMark } from "@/components/brand";
import { MotionToggle } from "@/components/sea/motion-toggle";

export interface JoinChoice {
  name: string;
  stream: MediaStream;
  audio: boolean;
  video: boolean;
}

/** "Ready to join?": your camera preview, mic and camera on/off, your name, and one button. In the site's look. */
export function PreJoin({
  title, name: fixedName, askName, actionLabel, onJoin, kicker = "Sprout2STEM interview", details,
}: {
  title: string;
  name?: string;
  askName?: boolean;
  actionLabel: "Join now" | "Ask to join";
  onJoin: (choice: JoinChoice) => Promise<string | null>;
  /** The small line above "Ready to join?". */
  kicker?: string;
  /** A meeting's time and agenda, under its name. */
  details?: ReactNode;
}) {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [blocked, setBlocked] = useState<string | null>(null);
  const [audio, setAudio] = useState(true);
  const [video, setVideo] = useState(true);
  const [name, setName] = useState(fixedName ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const handedOver = useRef(false);

  useEffect(() => {
    let cancelled = false;
    let got: MediaStream | null = null;
    (async () => {
      // A sharp picture (sent in full to one other person; the browser sends less when more join), clean sound.
      const voice = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
      const tries: MediaStreamConstraints[] = [{ audio: voice, video: CAMERA }, { audio: voice }, { video: true }];
      for (const constraints of tries) {
        try {
          got = await navigator.mediaDevices.getUserMedia(constraints);
          break;
        } catch {
          /* try the next combination */
        }
      }
      if (cancelled) {
        got?.getTracks().forEach((t) => t.stop());
        return;
      }
      if (askName) {
        try {
          // The name this browser used last time, unless one is being typed already.
          const saved = localStorage.getItem("hub-call-name");
          if (saved) setName((n) => n || saved);
        } catch {
          /* storage unavailable */
        }
      }
      const s = got ?? new MediaStream();
      if (s.getVideoTracks().length === 0) setVideo(false);
      if (s.getAudioTracks().length === 0) setAudio(false);
      if (!got || s.getVideoTracks().length === 0 || s.getAudioTracks().length === 0) {
        setBlocked("Your browser didn't share your camera or microphone. You can still join; to turn them on, allow them in the address bar and reload.");
      }
      setStream(s);
    })();
    return () => {
      cancelled = true;
      // The tracks go on into the call; stop them only if we never got there.
      if (!handedOver.current) got?.getTracks().forEach((t) => t.stop());
    };
  }, [askName]);

  useEffect(() => {
    stream?.getAudioTracks().forEach((t) => (t.enabled = audio));
    stream?.getVideoTracks().forEach((t) => (t.enabled = video));
  }, [stream, audio, video]);

  async function join() {
    if (!stream) return;
    const clean = name.trim();
    if (!clean) {
      setError("Enter your name.");
      return;
    }
    if (askName) {
      try {
        localStorage.setItem("hub-call-name", clean);
      } catch {
        /* storage unavailable */
      }
    }
    setBusy(true);
    setError(null);
    handedOver.current = true;
    const problem = await onJoin({ name: clean, stream, audio, video });
    if (problem) {
      handedOver.current = false;
      setError(problem);
      setBusy(false);
    }
  }

  const hasAudio = (stream?.getAudioTracks().length ?? 0) > 0;
  const hasVideo = (stream?.getVideoTracks().length ?? 0) > 0;

  return (
    <div className="call-stage call-stage-clear relative flex min-h-dvh items-center justify-center px-4 py-8">
      <div className="grid w-full max-w-5xl items-center gap-8 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div data-solid className="call-preview relative">
          <div className="aspect-video">
            <VideoTile name={name.trim() || "You"} stream={stream} mirrored self audio={audio} video={video && hasVideo} big />
          </div>
          <div className="absolute inset-x-0 bottom-4 flex justify-center gap-3">
            <CallButton label={audio ? "Turn off microphone" : "Turn on microphone"} off={!audio} disabled={!hasAudio} onClick={() => setAudio((a) => !a)}>
              <Icon name={audio ? "mic" : "mic-off"} />
            </CallButton>
            <CallButton label={video ? "Turn off camera" : "Turn on camera"} off={!video} disabled={!hasVideo} onClick={() => setVideo((v) => !v)}>
              <Icon name={video ? "camera" : "camera-off"} />
            </CallButton>
          </div>
        </div>

        <div className="text-center lg:text-left">
          <p className="flex items-center justify-center gap-3 lg:justify-start">
            <SproutMark className="size-9" />
            <span className="kicker text-[0.82rem]">{kicker}</span>
          </p>
          <h1 className="mt-5 text-[2.6rem] leading-[1.05] sm:text-[3.2rem]">Ready to join?</h1>
          <p className="mt-2 text-ink-2">{title}</p>
          {details}
          {askName ? (
            <div className="mx-auto mt-6 max-w-xs text-left lg:mx-0">
              <label htmlFor="call-name" className="block text-sm font-semibold text-ink-2">Your name</label>
              <input id="call-name" value={name} maxLength={80} autoComplete="name" onChange={(e) => setName(e.target.value)} className="input-base mt-1.5" />
            </div>
          ) : (
            <p className="mt-4 text-ink-2">You&apos;ll join as <strong className="text-ink">{fixedName}</strong></p>
          )}
          {blocked && <p className="mx-auto mt-4 max-w-sm text-sm text-warn lg:mx-0">{blocked}</p>}
          {error && <p role="alert" className="mx-auto mt-4 max-w-sm text-sm font-semibold text-danger lg:mx-0">{error}</p>}
          <button type="button" onClick={() => void join()} disabled={!stream || busy} className="btn btn-primary mt-7 min-h-13 px-8 text-[1.15rem]">
            {busy ? "Joining…" : actionLabel}
          </button>
          <p className="call-muted mt-5 flex items-center justify-center gap-2 text-sm lg:justify-start">
            <Icon name="lock" className="size-4" /> Private · not recorded
          </p>
        </div>
      </div>
      <MotionToggle />
    </div>
  );
}
