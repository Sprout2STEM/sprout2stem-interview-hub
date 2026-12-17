"use client";

import { useEffect, useState } from "react";

/**
 * The call's Settings panel: which camera, microphone and speaker to use (switched mid-call, no
 * reconnecting), noise cleanup, and background blur (worked out on this device; nothing is sent
 * anywhere). The speaker choice appears only where the browser lets a page choose it.
 */
export interface CallSettingsProps {
  stream: MediaStream;
  sinkId: string | null;
  onCamera: (deviceId: string) => Promise<string | null>;
  onMic: (deviceId: string) => Promise<string | null>;
  onSpeaker: (deviceId: string) => void;
  noise: boolean;
  onNoise: (on: boolean) => void;
  blur: boolean;
  /** Null while it can't be offered (no camera, or a browser that can't do it). */
  onBlur: ((on: boolean) => Promise<string | null>) | null;
  blurBusy: boolean;
}

const canChooseSpeaker = () => typeof HTMLMediaElement !== "undefined" && "setSinkId" in HTMLMediaElement.prototype;

export function CallSettings({ stream, sinkId, onCamera, onMic, onSpeaker, noise, onNoise, blur, onBlur, blurBusy }: CallSettingsProps) {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [speakers] = useState(canChooseSpeaker);
  useEffect(() => {
    let live = true;
    const read = () => void navigator.mediaDevices?.enumerateDevices().then((all) => live && setDevices(all)).catch(() => {});
    read();
    navigator.mediaDevices?.addEventListener("devicechange", read);
    return () => {
      live = false;
      navigator.mediaDevices?.removeEventListener("devicechange", read);
    };
  }, []);
  const current = (kind: "audio" | "video") => (kind === "audio" ? stream.getAudioTracks()[0] : stream.getVideoTracks()[0])?.getSettings().deviceId ?? "";
  const list = (kind: MediaDeviceKind) => devices.filter((d) => d.kind === kind && d.deviceId);
  const label = (d: MediaDeviceInfo, i: number, what: string) => d.label || `${what} ${i + 1}`;
  const run = async (p: Promise<string | null>) => setProblem(await p);

  const cameras = list("videoinput");
  const mics = list("audioinput");
  const outs = list("audiooutput");
  return (
    <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4 pt-2">
      <div>
        <label htmlFor="set-camera" className="block text-sm font-semibold">Camera</label>
        <select id="set-camera" className="input-base mt-1.5 text-sm" value={current("video")} disabled={cameras.length === 0}
          onChange={(e) => void run(onCamera(e.target.value))}>
          {cameras.length === 0 && <option value="">No camera</option>}
          {cameras.map((d, i) => <option key={d.deviceId} value={d.deviceId}>{label(d, i, "Camera")}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor="set-mic" className="block text-sm font-semibold">Microphone</label>
        <select id="set-mic" className="input-base mt-1.5 text-sm" value={current("audio")} disabled={mics.length === 0}
          onChange={(e) => void run(onMic(e.target.value))}>
          {mics.length === 0 && <option value="">No microphone</option>}
          {mics.map((d, i) => <option key={d.deviceId} value={d.deviceId}>{label(d, i, "Microphone")}</option>)}
        </select>
      </div>
      {speakers && outs.length > 0 && (
        <div>
          <label htmlFor="set-speaker" className="block text-sm font-semibold">Speaker</label>
          <select id="set-speaker" className="input-base mt-1.5 text-sm" value={sinkId ?? outs[0]!.deviceId} onChange={(e) => onSpeaker(e.target.value)}>
            {outs.map((d, i) => <option key={d.deviceId} value={d.deviceId}>{label(d, i, "Speaker")}</option>)}
          </select>
        </div>
      )}
      <label className="flex cursor-pointer items-start gap-3">
        <input type="checkbox" className="mt-1 size-4 accent-[var(--color-sun)]" checked={noise} onChange={(e) => onNoise(e.target.checked)} />
        <span>
          <span className="block font-semibold">Noise cleanup</span>
          <span className="call-muted block text-sm">Quiets typing, fans and echo, so your voice comes through clearly.</span>
        </span>
      </label>
      {onBlur && (
        <label className="flex cursor-pointer items-start gap-3">
          <input type="checkbox" className="mt-1 size-4 accent-[var(--color-sun)]" checked={blur} disabled={blurBusy} onChange={(e) => void run(onBlur(e.target.checked))} />
          <span>
            <span className="block font-semibold">Blur my background {blurBusy && <span className="call-muted font-normal">(starting…)</span>}</span>
            <span className="call-muted block text-sm">Worked out on this device. Nothing leaves your computer but the blurred picture.</span>
          </span>
        </label>
      )}
      {problem && <p role="alert" className="call-chat-problem text-sm font-semibold">{problem}</p>}
    </div>
  );
}
