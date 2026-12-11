"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { initials } from "@/lib/call/layout";

// Shared pieces of the Google Meet-style call screens. Colours follow Meet's dark theme.

const PATHS: Record<string, ReactNode> = {
  mic: <><rect x="9" y="2" width="6" height="12" rx="3" /><path d="M5 10a7 7 0 0 0 14 0M12 17v4M8 21h8" /></>,
  "mic-off": <><rect x="9" y="2" width="6" height="12" rx="3" /><path d="M5 10a7 7 0 0 0 14 0M12 17v4M8 21h8M3 3l18 18" /></>,
  camera: <><rect x="2" y="6" width="14" height="12" rx="2" /><path d="m16 10 6-3v10l-6-3" /></>,
  "camera-off": <><rect x="2" y="6" width="14" height="12" rx="2" /><path d="m16 10 6-3v10l-6-3M3 3l18 18" /></>,
  present: <><rect x="2" y="4" width="20" height="13" rx="2" /><path d="M12 14V8M9 11l3-3 3 3M8 21h8" /></>,
  leave: <path d="M3 14.5c5-4.5 13-4.5 18 0l-2.2 3-3.8-1.2v-3c-2.4-.9-4.6-.9-7 0v3L4.2 17.5z" fill="currentColor" stroke="none" />,
  info: <><circle cx="12" cy="12" r="9.5" /><path d="M12 16.5V11M12 7.6v.01" /></>,
  people: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6" /><circle cx="17" cy="9" r="2.5" /><path d="M16.5 14c3 0 5.5 2 5.5 5" /></>,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  fullscreen: <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />,
  copy: <><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h8" /></>,
  mail: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3.5 7 8.5 6 8.5-6" /></>,
};

export function Icon({ name, className = "size-6" }: { name: keyof typeof PATHS | string; className?: string }) {
  if (name === "more") {
    return (
      <svg viewBox="0 0 24 24" className={className} aria-hidden="true" fill="currentColor">
        <circle cx="12" cy="5" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="12" cy="19" r="1.8" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      {PATHS[name]}
    </svg>
  );
}

/** A round control: grey normally, red when something is off (mic, camera), blue when on (presenting). */
export function CallButton({ label, onClick, off, on, disabled, children, className = "" }: {
  label: string; onClick: () => void; off?: boolean; on?: boolean; disabled?: boolean; children: ReactNode; className?: string;
}) {
  const tone = off ? "bg-[#ea4335] text-white hover:bg-[#f06055]" : on ? "bg-[#8ab4f8] text-[#202124] hover:bg-[#aecbfa]" : "bg-[#3c4043] text-white hover:bg-[#4a4e51]";
  return (
    <button type="button" aria-label={label} title={label} aria-pressed={on ?? undefined} disabled={disabled} onClick={onClick}
      className={`inline-flex size-12 shrink-0 items-center justify-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8ab4f8] disabled:cursor-not-allowed disabled:opacity-40 ${tone} ${className}`}>
      {children}
    </button>
  );
}

/** An icon at the bottom right that opens a side panel. */
export function PanelButton({ label, active, count, onClick, children }: { label: string; active: boolean; count?: number; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-label={count ? `${label} (${count})` : label} title={label} aria-pressed={active} onClick={onClick}
      className={`relative inline-flex size-11 items-center justify-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-[#8ab4f8] ${active ? "bg-[#8ab4f8]/20 text-[#8ab4f8]" : "text-white hover:bg-white/10"}`}>
      {children}
      {count ? <span className="absolute -top-0.5 -right-0.5 min-w-5 rounded-full bg-[#5f6368] px-1 text-center text-[11px] font-semibold leading-5 text-white">{count}</span> : null}
    </button>
  );
}

// Classes, not inline styles: the Content Security Policy blocks style attributes.
const CIRCLE_COLOURS = ["bg-[#1a73e8]", "bg-[#c5590a]", "bg-[#188038]", "bg-[#8430ce]", "bg-[#c5221f]", "bg-[#007b83]", "bg-[#c11e6f]", "bg-[#5f6368]"];
const circleColour = (name: string) => CIRCLE_COLOURS[[...name].reduce((n, c) => n + c.charCodeAt(0), 0) % CIRCLE_COLOURS.length];

/** True while the stream's audio is loud enough to be speech (for the tile's blue outline). */
function useSpeaking(stream: MediaStream | null, enabled: boolean): boolean {
  const [speaking, setSpeaking] = useState(false);
  useEffect(() => {
    if (!stream || !enabled || stream.getAudioTracks().length === 0 || typeof AudioContext === "undefined") return;
    const ctx = new AudioContext();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    let source: MediaStreamAudioSourceNode | null = null;
    try {
      source = ctx.createMediaStreamSource(new MediaStream(stream.getAudioTracks()));
      source.connect(analyser);
    } catch {
      void ctx.close();
      return;
    }
    const data = new Uint8Array(analyser.fftSize);
    const timer = setInterval(() => {
      analyser.getByteTimeDomainData(data);
      let sum = 0;
      for (const v of data) sum += ((v - 128) / 128) ** 2;
      setSpeaking(Math.sqrt(sum / data.length) > 0.04);
    }, 250);
    return () => {
      clearInterval(timer);
      source?.disconnect();
      void ctx.close();
      setSpeaking(false);
    };
  }, [stream, enabled]);
  return speaking;
}

/** One person's tile: their video, or a coloured circle with their initial, and their name at the bottom left. */
export function VideoTile({ name, stream, self, mirrored, audio, video, screen, connecting, big }: {
  name: string; stream: MediaStream | null; self?: boolean; mirrored?: boolean; audio: boolean; video: boolean;
  /** A shared screen: shown whole instead of cropped to fill the tile. */
  screen?: boolean; connecting?: boolean; big?: boolean;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const speaking = useSpeaking(stream, audio);
  useEffect(() => {
    if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream;
  }, [stream]);
  const showVideo = video && !!stream && stream.getVideoTracks().length > 0;
  return (
    <figure className={`relative h-full min-h-0 w-full overflow-hidden rounded-xl bg-[#3c4043] transition-shadow ${speaking ? "ring-[3px] ring-[#8ab4f8]" : ""}`}>
      {/* Your own tile is always silent here, so you don't hear yourself. */}
      <video ref={ref} autoPlay playsInline muted={self} className={`absolute inset-0 h-full w-full ${screen ? "object-contain" : "object-cover"} ${mirrored ? "-scale-x-100" : ""} ${showVideo ? "" : "invisible"}`} />
      {!showVideo && (
        <div className="absolute inset-0 flex items-center justify-center">
          <span className={`flex items-center justify-center rounded-full font-medium text-white ${circleColour(name)} ${big ? "size-28 text-5xl" : "size-20 text-3xl"}`} aria-hidden="true">
            {initials(name)}
          </span>
        </div>
      )}
      {connecting && <div className="absolute inset-0 flex items-center justify-center bg-black/40 text-sm text-white/90">Connecting…</div>}
      {!audio && (
        <span className="absolute top-2.5 right-2.5 flex size-7 items-center justify-center rounded-full bg-black/50 text-white" title="Microphone off">
          <Icon name="mic-off" className="size-4" />
          <span className="sr-only">Microphone off</span>
        </span>
      )}
      <figcaption className="absolute bottom-2 left-2 max-w-[80%] truncate rounded-md bg-black/45 px-2 py-0.5 text-[13px] font-medium text-white">
        {name}{self ? " (you)" : ""}
      </figcaption>
    </figure>
  );
}
