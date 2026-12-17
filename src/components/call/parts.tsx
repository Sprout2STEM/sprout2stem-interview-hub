"use client";

import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { stepSpringWith, type SpringState } from "@/lib/spring";
import { initials } from "@/lib/call/layout";

// Shared pieces of the call screens, in the site's night look: teal-black surfaces, pale ink, and
// amber as the one accent (on, speaking, the main button). Off (mic, camera) uses the danger tint.

const PATHS: Record<string, ReactNode> = {
  mic: <><rect x="9" y="2" width="6" height="12" rx="3" /><path d="M5 10a7 7 0 0 0 14 0M12 17v4M8 21h8" /></>,
  "mic-off": <><rect x="9" y="2" width="6" height="12" rx="3" /><path d="M5 10a7 7 0 0 0 14 0M12 17v4M8 21h8M3 3l18 18" /></>,
  camera: <><rect x="2" y="6" width="14" height="12" rx="2" /><path d="m16 10 6-3v10l-6-3" /></>,
  "camera-off": <><rect x="2" y="6" width="14" height="12" rx="2" /><path d="m16 10 6-3v10l-6-3M3 3l18 18" /></>,
  present: <><rect x="2" y="4" width="20" height="13" rx="2" /><path d="M12 14V8M9 11l3-3 3 3M8 21h8" /></>,
  leave: <path d="M3 14.5c5-4.5 13-4.5 18 0l-2.2 3-3.8-1.2v-3c-2.4-.9-4.6-.9-7 0v3L4.2 17.5z" fill="currentColor" stroke="none" />,
  info: <><circle cx="12" cy="12" r="9.5" /><path d="M12 16.5V11M12 7.6v.01" /></>,
  people: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6" /><circle cx="17" cy="9" r="2.5" /><path d="M16.5 14c3 0 5.5 2 5.5 5" /></>,
  chat: <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-4.5 4v-4h-1A.5.5 0 0 1 4 15.5z" />,
  send: <path d="M4 12 20 4l-4 16-4-7zM12 13l8-9" />,
  lock: <><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></>,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  fullscreen: <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />,
  copy: <><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h8" /></>,
  mail: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3.5 7 8.5 6 8.5-6" /></>,
  hand: <path d="M8 12V5.5a1.5 1.5 0 0 1 3 0V11M11 10.5V4a1.5 1.5 0 0 1 3 0v6.5M14 10V5.5a1.5 1.5 0 0 1 3 0V13c0 4.4-2.6 8-6.5 8C7.9 21 6.5 19.5 5 17l-2-3.4a1.5 1.5 0 0 1 2.5-1.6L8 14.5" />,
  pin: <path d="M9 3h6l-1 6 3 3H7l3-3-1-6zM12 12v9" />,
  settings: <><circle cx="12" cy="12" r="3" /><path d="M12 2.5v3M12 18.5v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2.5 12h3M18.5 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1" /></>,
  grid: <><rect x="3" y="3" width="7.5" height="7.5" rx="1.5" /><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.5" /><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.5" /><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.5" /></>,
  speaker: <><rect x="3" y="3" width="18" height="12" rx="2" /><rect x="3" y="17.5" width="5" height="3.5" rx="1" /><rect x="9.5" y="17.5" width="5" height="3.5" rx="1" /><rect x="16" y="17.5" width="5" height="3.5" rx="1" /></>,
  pip: <><rect x="2" y="4" width="20" height="16" rx="2" /><rect x="12" y="11" width="8" height="7" rx="1" /></>,
  keyboard: <><rect x="2" y="6" width="20" height="12" rx="2" /><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10" /></>,
  unlock: <><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 7.5-2" /></>,
  "mute-all": <path d="M4 9h4l5-4v14l-5-4H4zM16 9l5 5M21 9l-5 5" />,
  remove: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M16 11h6" /></>,
  notes: <><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M8 8h8M8 12h8M8 16h5" /></>,
  blur: <><circle cx="12" cy="9" r="3.5" /><path d="M5.5 20c.8-3.6 3.4-6 6.5-6s5.7 2.4 6.5 6M2 4h.01M5 2h.01M22 4h.01M19 2h.01M2 15h.01M22 15h.01" /></>,
};

/** Signal strength as three bars (lib/call/quality.ts); nothing until it has been measured. */
export function SignalBars({ bars }: { bars: 0 | 1 | 2 | 3 }) {
  if (!bars) return null;
  const words = ["", "Weak connection", "Fair connection", "Good connection"][bars];
  return (
    <span className={`call-bars call-bars-${bars}`} title={words} role="img" aria-label={words}>
      <i /><i /><i />
    </span>
  );
}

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

/** A round control: glass normally, the danger tint when something is off (mic, camera), amber when on (presenting). */
export function CallButton({ label, onClick, off, on, disabled, children, className = "" }: {
  label: string; onClick: () => void; off?: boolean; on?: boolean; disabled?: boolean; children: ReactNode; className?: string;
}) {
  const tone = off ? "call-btn-off" : on ? "call-btn-on" : "call-btn";
  return (
    <button type="button" aria-label={label} title={label} aria-pressed={on ?? undefined} disabled={disabled} onClick={onClick}
      className={`inline-flex size-12 shrink-0 items-center justify-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${tone} ${className}`}>
      {children}
    </button>
  );
}

/** An icon at the bottom right that opens a side panel; a count shows what's new or how many are here. */
export function PanelButton({ label, active, count, onClick, children }: { label: string; active: boolean; count?: number; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-label={count ? `${label} ${count}` : label} title={label} aria-pressed={active} onClick={onClick}
      className={`relative inline-flex size-11 items-center justify-center rounded-full transition-colors ${active ? "call-panel-btn-on" : "call-panel-btn"}`}>
      {children}
      {count ? <span className="call-count absolute -top-0.5 -right-0.5 min-w-5 rounded-full px-1 text-center text-[11px] leading-5 font-bold">{count}</span> : null}
    </button>
  );
}

// Classes, not inline styles: the Content Security Policy blocks style attributes.
const CIRCLE_COLOURS = ["call-circle-leaf", "call-circle-sun", "call-circle-sky", "call-circle-rose", "call-circle-mint"];
const circleColour = (name: string) => CIRCLE_COLOURS[[...name].reduce((n, c) => n + c.charCodeAt(0), 0) % CIRCLE_COLOURS.length];

/**
 * True while the stream's audio is loud enough to be speech (for the tile's amber outline). With
 * motion allowed, the ring also follows the voice smoothly (#40): the loudness drives a spring
 * whose value goes to the tile as --speak (0–1), which sets the ring's width and glow.
 */
function useSpeaking(stream: MediaStream | null, enabled: boolean, tile: RefObject<HTMLElement | null>): boolean {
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
    const fig = tile.current;
    let frame = 0, last = 0;
    let level: SpringState = { x: 0, v: 0 };
    if (fig && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      fig.setAttribute("data-level", "on");
      const smooth = new Uint8Array(analyser.fftSize);
      const tick = (now: number) => {
        frame = requestAnimationFrame(tick);
        if (last && now - last < 33) return;
        const dt = last ? Math.min((now - last) / 1000, 0.25) : 1 / 30;
        last = now;
        analyser.getByteTimeDomainData(smooth);
        let sum = 0;
        for (const v of smooth) sum += ((v - 128) / 128) ** 2;
        const loud = Math.max(0, Math.min(1, (Math.sqrt(sum / smooth.length) - 0.02) / 0.12));
        level = stepSpringWith(level, loud, dt, 120, 0.7);
        fig.style.setProperty("--speak", Math.max(0, level.x).toFixed(3));
      };
      frame = requestAnimationFrame(tick);
    }
    const timer = setInterval(() => {
      analyser.getByteTimeDomainData(data);
      let sum = 0;
      for (const v of data) sum += ((v - 128) / 128) ** 2;
      setSpeaking(Math.sqrt(sum / data.length) > 0.04);
    }, 250);
    return () => {
      clearInterval(timer);
      cancelAnimationFrame(frame);
      fig?.style.removeProperty("--speak");
      fig?.removeAttribute("data-level");
      source?.disconnect();
      void ctx.close();
      setSpeaking(false);
    };
  }, [stream, enabled, tile]);
  return speaking;
}

/** One person's tile: their video, or a circle with their initial, and their name at the bottom left. */
export function VideoTile({ name, stream, self, mirrored, audio, video, screen, connecting, big, tileId, hand, bars = 0, pinned, onPin, onSpeaking, sinkId, small }: {
  /** Marks the tile for the layout springs (call-physics.tsx useTileFlip). */
  tileId?: string;
  name: string; stream: MediaStream | null; self?: boolean; mirrored?: boolean; audio: boolean; video: boolean;
  /** A shared screen: shown whole instead of cropped to fill the tile. */
  screen?: boolean; connecting?: boolean; big?: boolean;
  /** Their hand is up. */
  hand?: boolean;
  bars?: 0 | 1 | 2 | 3;
  /** Pinned to the stage; onPin toggles it (a button on the tile). */
  pinned?: boolean;
  onPin?: () => void;
  /** Told when they start or stop speaking (for the speaker view). */
  onSpeaking?: (speaking: boolean) => void;
  /** The speaker or headphones to play them on (where the browser lets the page choose). */
  sinkId?: string | null;
  /** A tile in the strip beside the stage: a smaller circle and name. */
  small?: boolean;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const figure = useRef<HTMLElement>(null);
  const speaking = useSpeaking(stream, audio, figure);
  useEffect(() => {
    if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream;
  }, [stream]);
  const told = useRef(onSpeaking);
  useEffect(() => {
    told.current = onSpeaking;
  }, [onSpeaking]);
  useEffect(() => {
    told.current?.(speaking);
  }, [speaking]);
  useEffect(() => {
    const el = ref.current as (HTMLVideoElement & { setSinkId?: (id: string) => Promise<void> }) | null;
    if (!self && sinkId && el?.setSinkId) void el.setSinkId(sinkId).catch(() => {});
  }, [sinkId, self]);
  const showVideo = video && !!stream && stream.getVideoTracks().length > 0;
  return (
    <figure ref={figure} data-tile={tileId} className={`call-tile relative h-full min-h-0 w-full overflow-hidden rounded-2xl transition-shadow ${speaking ? "call-tile-speaking" : ""}`}>
      {/* Your own tile is always silent here, so you don't hear yourself. */}
      <video ref={ref} autoPlay playsInline muted={self} className={`absolute inset-0 h-full w-full ${screen ? "object-contain" : "object-cover"} ${mirrored ? "-scale-x-100" : ""} ${showVideo ? "" : "invisible"}`} />
      {!showVideo && (
        <div className="absolute inset-0 flex items-center justify-center">
          <span className={`flex items-center justify-center rounded-full font-serif ${circleColour(name)} ${big ? "size-28 text-5xl" : small ? "size-12 text-xl" : "size-20 text-3xl"}`} aria-hidden="true">
            {initials(name)}
          </span>
        </div>
      )}
      {connecting && <div className="absolute inset-0 flex items-center justify-center bg-paper/60 text-sm text-ink">Connecting…</div>}
      <span className="absolute top-2.5 left-2.5 flex items-center gap-1.5">
        {hand && (
          <span className="call-tile-hand flex h-7 items-center rounded-full px-2" title="Hand raised">
            <Icon name="hand" className="size-4" /><span className="sr-only">Hand raised</span>
          </span>
        )}
        {!self && <SignalBars bars={bars} />}
      </span>
      <span className="absolute top-2.5 right-2.5 flex items-center gap-1.5">
        {onPin && (
          <button type="button" onClick={onPin} aria-pressed={!!pinned} aria-label={pinned ? `Unpin ${name}` : `Pin ${name}`} title={pinned ? "Unpin" : "Pin to the stage"}
            className={`call-tile-pin flex size-7 items-center justify-center rounded-full ${pinned ? "is-pinned" : ""}`}>
            <Icon name="pin" className="size-4" />
          </button>
        )}
        {!audio && (
          <span className="call-tile-muted flex size-7 items-center justify-center rounded-full" title="Microphone off">
            <Icon name="mic-off" className="size-4" />
            <span className="sr-only">Microphone off</span>
          </span>
        )}
      </span>
      <figcaption className={`call-tile-name absolute bottom-2.5 left-2.5 max-w-[80%] truncate rounded-full px-2.5 py-0.5 font-semibold ${small ? "text-[11px]" : "text-[13px]"}`}>
        {name}{self ? " (you)" : ""}
      </figcaption>
    </figure>
  );
}
