"use client";

import { useEffect, useRef, useState } from "react";
import { CallButton, Icon, VideoTile } from "./parts";

export interface JoinChoice {
  name: string;
  stream: MediaStream;
  audio: boolean;
  video: boolean;
}

/** Google Meet's "Ready to join?": your camera preview, mic and camera on/off, and one button. */
export function PreJoin({
  title, name: fixedName, askName, actionLabel, onJoin,
}: {
  title: string;
  name?: string;
  askName?: boolean;
  actionLabel: "Join now" | "Ask to join";
  onJoin: (choice: JoinChoice) => Promise<string | null>;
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
      // 640×360 keeps a call of four smooth: each browser sends its picture to everyone else.
      const tries: MediaStreamConstraints[] = [{ audio: true, video: { width: { ideal: 640 }, height: { ideal: 360 } } }, { audio: true }, { video: true }];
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
    <div className="flex min-h-dvh items-center justify-center bg-[#202124] px-4 py-8 text-white">
      <div className="grid w-full max-w-5xl items-center gap-8 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div className="relative">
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

        <div className="text-center">
          <h1 className="font-sans text-[1.75rem] font-normal text-white">Ready to join?</h1>
          <p className="mt-2 text-white/70">{title}</p>
          {askName ? (
            <div className="mx-auto mt-6 max-w-xs text-left">
              <label htmlFor="call-name" className="block text-sm text-white/80">Your name</label>
              <input id="call-name" value={name} maxLength={80} autoComplete="name" onChange={(e) => setName(e.target.value)}
                className="mt-1 w-full rounded-md border border-white/30 bg-transparent px-3 py-2 text-white placeholder:text-white/40 focus:border-sky-300 focus:outline-none" />
            </div>
          ) : (
            <p className="mt-4 text-white/80">You&apos;ll join as <strong>{fixedName}</strong></p>
          )}
          {blocked && <p className="mx-auto mt-4 max-w-sm text-sm text-amber-200">{blocked}</p>}
          {error && <p role="alert" className="mx-auto mt-4 max-w-sm text-sm font-semibold text-red-300">{error}</p>}
          <button type="button" onClick={() => void join()} disabled={!stream || busy}
            className="mt-6 inline-flex h-12 items-center rounded-full bg-[#8ab4f8] px-8 font-semibold text-[#202124] transition-colors hover:bg-[#aecbfa] disabled:opacity-50">
            {busy ? "Joining…" : actionLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
