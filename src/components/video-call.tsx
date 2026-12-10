"use client";

import { useEffect, useRef, useState } from "react";
import { Alert, Button, cx } from "@/components/ui";

/**
 * Video calls inside the Hub. Browsers send audio and video straight to each other (WebRTC, a
 * "mesh" of up to four people); /api/call/[id] only relays the short setup messages, and the
 * database decides who may take part. Public STUN servers help browsers find a direct route; some
 * strict networks block direct connections, so a backup link is offered.
 *
 * Recording (host only, and only after the applicant agreed): the host's browser draws everyone's
 * video onto a canvas, mixes the audio, and records it with MediaRecorder. The file is saved on the
 * host's computer and never uploaded. Everyone in the call sees that it is recording.
 */
const ICE: RTCConfiguration = { iceServers: [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }] };

type Kind = "join" | "offer" | "answer" | "candidate" | "leave" | "state";
interface Signal { id: number; from_user: string; kind: Kind; payload: Record<string, unknown> }
interface Peer { pc: RTCPeerConnection; label: string; stream: MediaStream | null; pending: RTCIceCandidateInit[]; offered: boolean }
export interface CallView { id: string; label: string; stream: MediaStream | null; state: RTCPeerConnectionState }

class CallSession {
  private peers = new Map<string, Peer>();
  private me: string | null = null;
  private lastId = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  private readonly startedAt = Date.now();

  constructor(
    private readonly interviewId: string,
    private readonly local: MediaStream,
    private readonly onChange: (views: CallView[]) => void,
    private readonly onRefused: () => void,
    private readonly onRecording: (on: boolean) => void = () => {},
  ) {}

  private get url() {
    return `/api/call/${this.interviewId}`;
  }

  async start() {
    await this.post({ kind: "join" });
    void this.poll();
  }

  stop() {
    if (this.stopped) return;
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    void this.post({ kind: "leave" }).catch(() => {});
    for (const id of [...this.peers.keys()]) this.close(id);
  }

  /** Tells everyone in the call that recording started or stopped (staff only; refused without consent). */
  async announceRecording(on: boolean): Promise<{ ok: boolean; code?: string }> {
    const res = await fetch(this.url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "state", payload: { recording: on } }) });
    if (res.ok) return { ok: true };
    const body = (await res.json().catch(() => ({}))) as { code?: string };
    return { ok: false, code: body.code };
  }

  /** For when the page is closed: the browser still delivers this. */
  leaveOnUnload() {
    navigator.sendBeacon?.(this.url, new Blob([JSON.stringify({ kind: "leave" })], { type: "application/json" }));
  }

  private async post(body: { kind: Kind; to?: string; payload?: unknown }) {
    const res = await fetch(this.url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (res.status === 403 && !this.stopped) this.onRefused();
  }

  private async poll() {
    if (this.stopped) return;
    try {
      const res = await fetch(`${this.url}?after=${this.lastId}`, { cache: "no-store" });
      if (res.status === 403) {
        this.onRefused();
        return;
      }
      if (res.ok) {
        const data = (await res.json()) as { me: string; signals: Signal[] };
        this.me = data.me;
        for (const s of data.signals) {
          this.lastId = Math.max(this.lastId, s.id);
          try {
            await this.handle(s);
          } catch (e) {
            console.warn("video call:", (e as Error).message);
          }
        }
      }
    } catch {
      // A network blip: the next poll catches up.
    }
    const settling = Date.now() - this.startedAt < 60_000 || [...this.peers.values()].some((p) => p.pc.connectionState !== "connected");
    if (!this.stopped) this.timer = setTimeout(() => void this.poll(), settling ? 1000 : 3000);
  }

  private async handle(s: Signal) {
    const from = s.from_user;
    if (s.kind === "join") {
      const label = typeof s.payload.label === "string" ? s.payload.label : "Participant";
      if (s.payload.reply !== true) {
        // Someone (re)joined: start a fresh connection with them and tell them we're here.
        this.close(from);
        void this.post({ kind: "join", to: from, payload: { reply: true } });
      }
      const peer = this.peers.get(from) ?? this.create(from, label);
      peer.label = label;
      // In each pair, the person with the smaller id starts the connection, so exactly one side does.
      if (this.me && this.me < from && !peer.offered) await this.offer(from);
    } else if (s.kind === "offer") {
      const peer = this.peers.get(from) ?? this.create(from, "Participant");
      if (peer.pc.signalingState !== "stable") {
        if (this.me && this.me < from) return; // both offered at once: ours wins
        await peer.pc.setLocalDescription({ type: "rollback" });
      }
      await peer.pc.setRemoteDescription(s.payload as unknown as RTCSessionDescriptionInit);
      await this.flush(peer);
      await peer.pc.setLocalDescription(await peer.pc.createAnswer());
      void this.post({ kind: "answer", to: from, payload: peer.pc.localDescription!.toJSON() });
    } else if (s.kind === "answer") {
      const peer = this.peers.get(from);
      if (peer && peer.pc.signalingState === "have-local-offer") {
        await peer.pc.setRemoteDescription(s.payload as unknown as RTCSessionDescriptionInit);
        await this.flush(peer);
      }
    } else if (s.kind === "candidate") {
      const peer = this.peers.get(from);
      if (!peer) return;
      const c = s.payload as unknown as RTCIceCandidateInit;
      if (peer.pc.remoteDescription) await peer.pc.addIceCandidate(c).catch(() => {});
      else peer.pending.push(c);
    } else if (s.kind === "leave") {
      this.close(from);
    } else if (s.kind === "state") {
      this.onRecording(s.payload.recording === true);
    }
    this.emit();
  }

  private create(id: string, label: string): Peer {
    const pc = new RTCPeerConnection(ICE);
    const peer: Peer = { pc, label, stream: null, pending: [], offered: false };
    for (const track of this.local.getTracks()) pc.addTrack(track, this.local);
    pc.ontrack = (e) => {
      peer.stream = e.streams[0] ?? new MediaStream([e.track]);
      this.emit();
    };
    pc.onicecandidate = (e) => {
      if (e.candidate) void this.post({ kind: "candidate", to: id, payload: e.candidate.toJSON() });
    };
    pc.onconnectionstatechange = () => {
      this.emit();
      if (pc.connectionState === "failed" && this.me && this.me < id) void this.offer(id, true);
    };
    this.peers.set(id, peer);
    this.emit();
    return peer;
  }

  private async offer(id: string, restart = false) {
    const peer = this.peers.get(id);
    if (!peer || this.stopped) return;
    peer.offered = true;
    await peer.pc.setLocalDescription(await peer.pc.createOffer({ iceRestart: restart }));
    void this.post({ kind: "offer", to: id, payload: peer.pc.localDescription!.toJSON() });
  }

  private async flush(peer: Peer) {
    for (const c of peer.pending.splice(0)) await peer.pc.addIceCandidate(c).catch(() => {});
  }

  private close(id: string) {
    const peer = this.peers.get(id);
    if (!peer) return;
    peer.pc.close();
    this.peers.delete(id);
    this.emit();
  }

  private emit() {
    this.onChange([...this.peers.entries()].map(([id, p]) => ({ id, label: p.label, stream: p.stream, state: p.pc.connectionState })));
  }
}

const RECORD_TYPES = ["video/webm;codecs=vp8,opus", "video/webm", "video/mp4"];

/**
 * Records the call in this browser: everyone's video drawn side by side on a canvas (15 frames a
 * second), plus everyone's audio mixed together. Nothing leaves this computer.
 */
class Recorder {
  private readonly canvas = document.createElement("canvas");
  private readonly ctx: CanvasRenderingContext2D;
  private readonly audio = new AudioContext();
  private readonly dest: MediaStreamAudioDestinationNode;
  private readonly videos = new Map<MediaStream, HTMLVideoElement>();
  private readonly connected = new Set<string>();
  private readonly chunks: Blob[] = [];
  private readonly rec: MediaRecorder;
  private readonly timer: ReturnType<typeof setInterval>;
  readonly type: string;

  constructor(private readonly sources: () => { label: string; stream: MediaStream | null }[]) {
    this.canvas.width = 1280;
    this.canvas.height = 720;
    this.ctx = this.canvas.getContext("2d")!;
    this.dest = this.audio.createMediaStreamDestination();
    this.type = RECORD_TYPES.find((t) => MediaRecorder.isTypeSupported(t)) ?? "";
    this.draw();
    this.timer = setInterval(() => this.draw(), 1000 / 15);
    const tracks = [...this.canvas.captureStream(15).getVideoTracks(), ...this.dest.stream.getAudioTracks()];
    this.rec = new MediaRecorder(new MediaStream(tracks), { ...(this.type ? { mimeType: this.type } : {}), videoBitsPerSecond: 1_000_000, audioBitsPerSecond: 64_000 });
    this.rec.ondataavailable = (e) => {
      if (e.data.size) this.chunks.push(e.data);
    };
    this.rec.start(5000);
  }

  private videoFor(stream: MediaStream): HTMLVideoElement {
    let v = this.videos.get(stream);
    if (!v) {
      v = document.createElement("video");
      v.muted = true;
      v.playsInline = true;
      v.srcObject = stream;
      void v.play().catch(() => {});
      this.videos.set(stream, v);
    }
    return v;
  }

  private draw() {
    const list = this.sources().filter((s): s is { label: string; stream: MediaStream } => !!s.stream);
    // Mix in the audio of anyone new to the call.
    for (const s of list) {
      for (const t of s.stream.getAudioTracks()) {
        if (this.connected.has(t.id)) continue;
        this.audio.createMediaStreamSource(new MediaStream([t])).connect(this.dest);
        this.connected.add(t.id);
      }
    }
    const { ctx } = this;
    const W = this.canvas.width;
    const H = this.canvas.height;
    ctx.fillStyle = "#101a16";
    ctx.fillRect(0, 0, W, H);
    const cols = list.length <= 1 ? 1 : 2;
    const rows = Math.max(1, Math.ceil(list.length / cols));
    const tw = W / cols;
    const th = H / rows;
    ctx.font = "20px sans-serif";
    list.forEach((s, i) => {
      const x = (i % cols) * tw;
      const y = Math.floor(i / cols) * th;
      const v = this.videoFor(s.stream);
      if (v.videoWidth && v.videoHeight) {
        const scale = Math.min(tw / v.videoWidth, th / v.videoHeight);
        const w = v.videoWidth * scale;
        const h = v.videoHeight * scale;
        ctx.drawImage(v, x + (tw - w) / 2, y + (th - h) / 2, w, h);
      }
      ctx.fillStyle = "rgba(0,0,0,0.6)";
      ctx.fillRect(x + 10, y + th - 40, ctx.measureText(s.label).width + 20, 30);
      ctx.fillStyle = "#ffffff";
      ctx.fillText(s.label, x + 20, y + th - 18);
    });
  }

  stop(): Promise<Blob> {
    clearInterval(this.timer);
    return new Promise((resolve) => {
      this.rec.onstop = () => {
        void this.audio.close();
        for (const v of this.videos.values()) v.srcObject = null;
        resolve(new Blob(this.chunks, { type: this.type || "video/webm" }));
      };
      this.rec.stop();
    });
  }
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "").slice(0, 40) || "interview";

const STATE_LABEL: Partial<Record<RTCPeerConnectionState, string>> = {
  new: "connecting…", connecting: "connecting…", disconnected: "reconnecting…", failed: "can't connect",
};

function VideoTile({ stream, label, state, self }: { stream: MediaStream | null; label: string; state?: RTCPeerConnectionState; self?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream;
  }, [stream]);
  const note = state ? STATE_LABEL[state] : undefined;
  return (
    <figure className="relative overflow-hidden rounded-[var(--radius-panel)] bg-ink" data-call-tile={self ? "self" : "remote"} data-state={state ?? "self"}>
      <video ref={ref} autoPlay playsInline muted={self} className={cx("aspect-video w-full object-cover", self && "-scale-x-100")} />
      <figcaption className="absolute bottom-2 left-2 rounded bg-ink/75 px-2 py-0.5 text-sm text-white">
        {label}{note ? ` · ${note}` : ""}
      </figcaption>
    </figure>
  );
}

export function VideoCall({ interviewId, backupUrl, joinLabel = "Join the video call", host = false, recordingAllowed = false, recordingName = "interview" }: {
  interviewId: string;
  backupUrl?: string | null;
  joinLabel?: string;
  /** The interviewer: can record, once the applicant has agreed. */
  host?: boolean;
  recordingAllowed?: boolean;
  /** Used in the recording's file name. */
  recordingName?: string;
}) {
  const [session, setSession] = useState<CallSession | null>(null);
  const [local, setLocal] = useState<MediaStream | null>(null);
  const [views, setViews] = useState<CallView[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const [mic, setMic] = useState(true);
  const [cam, setCam] = useState(true);
  const [joinedAt, setJoinedAt] = useState(0);
  const [now, setNow] = useState(0);
  const [recording, setRecording] = useState(false);
  const [othersRecording, setOthersRecording] = useState(false);
  const [saved, setSaved] = useState<{ url: string; name: string; mb: number } | null>(null);
  const [recordError, setRecordError] = useState<string | null>(null);
  const recorder = useRef<Recorder | null>(null);
  const sources = useRef<{ label: string; stream: MediaStream | null }[]>([]);

  useEffect(() => {
    sources.current = [{ label: "Interviewer", stream: local }, ...views.map((v) => ({ label: v.label, stream: v.stream }))];
  }, [local, views]);

  // Closing the tab while recording would lose the file: ask first.
  useEffect(() => {
    if (!recording) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [recording]);

  useEffect(() => () => {
    if (saved) URL.revokeObjectURL(saved.url);
  }, [saved]);

  useEffect(() => {
    if (!session) return;
    const tick = setInterval(() => setNow(Date.now()), 5000);
    const unload = () => session.leaveOnUnload();
    window.addEventListener("pagehide", unload);
    return () => {
      clearInterval(tick);
      window.removeEventListener("pagehide", unload);
      session.stop();
    };
  }, [session]);

  useEffect(() => () => local?.getTracks().forEach((t) => t.stop()), [local]);

  async function join() {
    setProblem(null);
    setJoining(true);
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 360 } }, audio: { echoCancellation: true, noiseSuppression: true } });
      setCam(true);
    } catch {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        setCam(false);
      } catch {
        setProblem("We couldn't use your camera or microphone. Allow them in your browser (the camera icon in the address bar), then try again.");
        setJoining(false);
        return;
      }
    }
    const s = new CallSession(interviewId, stream, setViews, () =>
      setProblem("The video call isn't open to you right now. Stay on this page: it opens once the interview room does."), setOthersRecording);
    setMic(true);
    setLocal(stream);
    setSession(s);
    setJoinedAt(Date.now());
    setNow(Date.now());
    await s.start();
    setJoining(false);
  }

  async function startRecording() {
    if (!session) return;
    setRecordError(null);
    if (typeof MediaRecorder === "undefined" || typeof AudioContext === "undefined") {
      setRecordError("This browser can't record. Use the latest Chrome or Edge on a computer.");
      return;
    }
    const res = await session.announceRecording(true);
    if (!res.ok) {
      setRecordError(res.code === "needs_consent" ? "The applicant hasn't agreed to recording, so this interview can't be recorded." : "Recording couldn't start. Try again.");
      return;
    }
    try {
      recorder.current = new Recorder(() => sources.current);
      setRecording(true);
    } catch {
      void session.announceRecording(false);
      setRecordError("This browser can't record. Use the latest Chrome or Edge on a computer.");
    }
  }

  async function stopRecording() {
    const r = recorder.current;
    recorder.current = null;
    setRecording(false);
    void session?.announceRecording(false);
    if (!r) return;
    const blob = await r.stop();
    const ext = r.type.includes("mp4") ? "mp4" : "webm";
    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
    const file = { url: URL.createObjectURL(blob), name: `${slug(recordingName)}-${stamp}.${ext}`, mb: Math.max(1, Math.round(blob.size / 1_048_576)) };
    setSaved(file);
    const a = document.createElement("a");
    a.href = file.url;
    a.download = file.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  async function leave() {
    if (recording) await stopRecording();
    session?.stop();
    setSession(null);
    setLocal(null);
    setViews([]);
  }

  function toggleMic() {
    local?.getAudioTracks().forEach((t) => (t.enabled = !mic));
    setMic(!mic);
  }

  function toggleCam() {
    local?.getVideoTracks().forEach((t) => (t.enabled = !cam));
    setCam(!cam);
  }

  const waitedLong = session && now - joinedAt > 25_000;
  const stuck = waitedLong && views.some((v) => v.state !== "connected");

  if (!session) {
    return (
      <div className="space-y-2">
        <Button onClick={join} disabled={joining}>{joining ? "Starting your camera…" : joinLabel}</Button>
        <p className="text-sm text-ink-3">The video call runs inside the Hub. It&apos;s recorded only if the applicant agrees.</p>
        {problem && <Alert tone="warning">{problem}</Alert>}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {(recording || othersRecording) && (
        <p role="status" className="inline-flex items-center gap-2 rounded-full bg-danger-tint px-3 py-1 text-sm font-semibold text-danger">
          <span aria-hidden="true">●</span> Recording: this call is being recorded
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <VideoTile stream={local} label="You" self />
        {views.map((v) => <VideoTile key={v.id} stream={v.stream} label={v.label} state={v.state} />)}
      </div>
      <p className="text-sm text-ink-2" aria-live="polite">
        {views.length === 0 ? "Waiting for the others to join the video call…" : `In the call: ${views.map((v) => v.label).join(", ")}`}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={toggleMic} aria-pressed={!mic}>{mic ? "Mute" : "Unmute"}</Button>
        <Button variant="secondary" onClick={toggleCam} aria-pressed={!cam}>{cam ? "Turn camera off" : "Turn camera on"}</Button>
        {host && (recording
          ? <Button variant="danger" onClick={() => void stopRecording()}>Stop recording and save</Button>
          : <Button variant="secondary" onClick={() => void startRecording()} disabled={!recordingAllowed}>Start recording</Button>)}
        <Button variant="quiet" onClick={() => void leave()}>Leave the video call</Button>
      </div>
      {host && !recordingAllowed && !recording && <p className="text-sm text-ink-3">Recording is off: the applicant hasn&apos;t agreed to it. They can agree on their waiting-room page.</p>}
      {recordError && <Alert tone="warning">{recordError}</Alert>}
      {saved && (
        <Alert tone="success">
          Recording saved to this computer ({saved.mb} MB). <a href={saved.url} download={saved.name}>Download it again</a>. It isn&apos;t stored in the Hub: keep it private, and delete it when it&apos;s no longer needed.
        </Alert>
      )}
      {stuck && (
        <Alert tone="warning">
          Video isn&apos;t connecting on this network.{" "}
          {backupUrl ? <a href={backupUrl} target="_blank" rel="noopener noreferrer">Use the Google Meet link instead</a> : "Try leaving and joining again, or switch to another network such as a phone hotspot."}
        </Alert>
      )}
      {problem && <Alert tone="warning">{problem}</Alert>}
    </div>
  );
}
