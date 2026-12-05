"use client";

import { useEffect, useRef, useState } from "react";
import { recordDeviceCheck } from "../actions";
import { Alert, Button, cx } from "@/components/ui";

type Result = "untested" | "pass" | "fail";

/**
 * Local-only device check: camera preview, microphone level, speaker tone, browser support and a
 * connection check to the Hub. Media never leaves the device.
 */
export function DeviceCheck() {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const [camera, setCamera] = useState<Result>("untested");
  const [mic, setMic] = useState<Result>("untested");
  const [speaker, setSpeaker] = useState<Result>("untested");
  const [network, setNetwork] = useState<Result>("untested");
  const [browser, setBrowser] = useState<Result>("untested");
  const [level, setLevel] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    const ok = !!navigator.mediaDevices?.getUserMedia && typeof RTCPeerConnection !== "undefined";
    const check = setTimeout(() => setBrowser(ok ? "pass" : "fail"), 0);
    const t0 = performance.now();
    fetch("/api/health", { cache: "no-store" })
      .then((r) => setNetwork(r.ok && performance.now() - t0 < 3000 ? "pass" : "fail"))
      .catch(() => setNetwork("fail"));
    return () => {
      clearTimeout(check);
      stream.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  async function start() {
    setError(null);
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      stream.current = s;
      if (video.current) video.current.srcObject = s;
      setCamera(s.getVideoTracks().length ? "pass" : "fail");
      const ctx = new AudioContext();
      const analyser = ctx.createAnalyser();
      ctx.createMediaStreamSource(s).connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      let heard = false;
      const tick = () => {
        if (!stream.current) return;
        analyser.getByteFrequencyData(data);
        const avg = data.reduce((a, b) => a + b, 0) / data.length;
        setLevel(Math.min(100, Math.round(avg * 1.6)));
        if (avg > 12 && !heard) { heard = true; setMic("pass"); }
        requestAnimationFrame(tick);
      };
      tick();
    } catch (e) {
      const name = (e as DOMException).name;
      setCamera("fail");
      setMic("fail");
      setError(name === "NotAllowedError"
        ? "Your browser blocked the camera or microphone. Allow access in the address bar, or try another browser. On a school Chromebook, your school may block cameras — try a personal device or ask for an in-person interview."
        : name === "NotFoundError" ? "We couldn't find a camera or microphone on this device." : "The camera or microphone couldn't start. Close other apps that might be using it and try again.");
    }
  }

  function playTone() {
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    gain.gain.value = 0.08;
    osc.frequency.value = 523;
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 1);
  }

  async function finish() {
    await recordDeviceCheck({
      camera: camera === "pass", mic: mic === "pass", speaker: speaker === "pass", network: network === "pass",
      browser: navigator.userAgent.slice(0, 100), platform: (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ?? "unknown",
    });
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    setSaved(true);
  }

  const rows: [string, Result, string][] = [
    ["Browser supports video calls", browser, "Use a recent version of Chrome, Edge, Firefox or Safari."],
    ["Connection to the Hub", network, "Your connection looks slow or blocked. Try another network."],
    ["Camera", camera, "Start the test and allow camera access."],
    ["Microphone", mic, "Say something — the bar should move."],
    ["Speakers or headphones", speaker, "Play the tone and confirm you heard it."],
  ];

  return (
    <div className="grid gap-8 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="space-y-4">
        <div className="aspect-video overflow-hidden rounded-[var(--radius-panel)] border border-line bg-ink">
          <video ref={video} autoPlay playsInline muted className="size-full -scale-x-100 object-cover" aria-label="Your camera preview" />
        </div>
        <div>
          <p className="text-sm font-semibold">Microphone level</p>
          <div className="mt-1 h-3 overflow-hidden rounded-full bg-sunken" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={level} aria-label="Microphone level">
            <div className="h-full bg-leaf transition-[width] duration-100" style={{ width: `${level}%` }} />
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={start}>Start the test</Button>
          <Button variant="secondary" onClick={playTone}>Play a test tone</Button>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <span>Did you hear the tone?</span>
          <Button variant="quiet" className="min-h-9" onClick={() => setSpeaker("pass")}>Yes</Button>
          <Button variant="quiet" className="min-h-9" onClick={() => setSpeaker("fail")}>No</Button>
        </div>
        {error && <Alert tone="danger">{error}</Alert>}
      </div>
      <div className="space-y-4">
        <ul className="divide-y divide-line rounded-[var(--radius-panel)] border border-line bg-surface">
          {rows.map(([label, r, help]) => (
            <li key={label} className="px-4 py-3">
              <p className="flex items-center justify-between gap-3 font-semibold">
                {label}
                <span className={cx("text-sm", r === "pass" ? "text-leaf-dark" : r === "fail" ? "text-danger" : "text-ink-3")}>
                  {r === "pass" ? "Working" : r === "fail" ? "Problem" : "Not tested"}
                </span>
              </p>
              {r !== "pass" && <p className="text-sm text-ink-3">{help}</p>}
            </li>
          ))}
        </ul>
        {saved ? <Alert tone="success" title="Result saved">If anything didn&apos;t work, contact the recruitment team before your interview — we can switch you to an in-person interview.</Alert>
          : <Button variant="secondary" onClick={finish}>Finish and save result</Button>}
      </div>
    </div>
  );
}
