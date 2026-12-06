"use client";

import { useEffect, useRef, useState } from "react";
import { Alert, Button, cx } from "@/components/ui";

/**
 * Video calls inside the Hub. Browsers send audio and video straight to each other (WebRTC, a
 * "mesh" of up to four people); /api/call/[id] only relays the short setup messages, and the
 * database decides who may take part. Nothing is recorded. Public STUN servers help browsers find
 * a direct route; some strict networks block direct connections, so a backup link is offered.
 */
const ICE: RTCConfiguration = { iceServers: [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }] };

type Kind = "join" | "offer" | "answer" | "candidate" | "leave";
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

export function VideoCall({ interviewId, backupUrl, joinLabel = "Join the video call" }: { interviewId: string; backupUrl?: string | null; joinLabel?: string }) {
  const [session, setSession] = useState<CallSession | null>(null);
  const [local, setLocal] = useState<MediaStream | null>(null);
  const [views, setViews] = useState<CallView[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const [mic, setMic] = useState(true);
  const [cam, setCam] = useState(true);
  const [joinedAt, setJoinedAt] = useState(0);
  const [now, setNow] = useState(0);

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
      setProblem("The video call isn't open to you right now. Stay on this page: it opens once the interview room does."));
    setMic(true);
    setLocal(stream);
    setSession(s);
    setJoinedAt(Date.now());
    setNow(Date.now());
    await s.start();
    setJoining(false);
  }

  function leave() {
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
        <p className="text-sm text-ink-3">The video call runs inside the Hub. Nothing is recorded.</p>
        {problem && <Alert tone="warning">{problem}</Alert>}
      </div>
    );
  }

  return (
    <div className="space-y-3">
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
        <Button variant="quiet" onClick={leave}>Leave the video call</Button>
      </div>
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
