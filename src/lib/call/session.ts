// The browser side of an interview call. Browsers send audio and video straight to each other
// (WebRTC, a "mesh" of up to four people); /api/call/[id] only relays the short setup messages, and
// the database decides who may take part. Adapted from the Hub's earlier call (git 56aa379^,
// src/components/video-call.tsx).

const ICE: RTCConfiguration = { iceServers: [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }] };

type Kind = "join" | "offer" | "answer" | "candidate" | "leave" | "media" | "admitted" | "denied" | "ended";
interface Signal { id: number; from_person: string | null; kind: Kind; payload: Record<string, unknown> }
interface Peer { pc: RTCPeerConnection; stream: MediaStream | null; pending: RTCIceCandidateInit[]; offered: boolean; audio: boolean; video: boolean }

export interface RemoteTile { id: string; name: string; stream: MediaStream | null; audio: boolean; video: boolean; connecting: boolean }
export interface CallPerson { id: string; name: string; kind: "team" | "applicant"; state: "waiting" | "admitted" }
export interface CallMeta { state: string; kind: string; status: string; backup: string | null; people: CallPerson[] }
export type GoneReason = "ended" | "denied" | "removed";

export interface CallSessionOptions {
  callId: string;
  person: string;
  secret: string;
  local: MediaStream;
  audio: boolean;
  video: boolean;
  onTiles: (tiles: RemoteTile[]) => void;
  onMeta: (meta: CallMeta) => void;
  onGone: (reason: GoneReason) => void;
}

export class CallSession {
  private peers = new Map<string, Peer>();
  private names = new Map<string, string>();
  private lastId = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  private joined = false;
  private readonly startedAt = Date.now();
  private media: { audio: boolean; video: boolean };

  constructor(private readonly o: CallSessionOptions) {
    this.media = { audio: o.audio, video: o.video };
  }

  private get url() {
    return `/api/call/${this.o.callId}`;
  }

  private get headers() {
    return { "Content-Type": "application/json", "x-call-person": this.o.person, "x-call-secret": this.o.secret };
  }

  start() {
    void this.poll();
  }

  stop() {
    if (this.stopped) return;
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    if (this.joined) void this.post({ kind: "leave" }).catch(() => {});
    for (const id of [...this.peers.keys()]) this.close(id);
  }

  /** For when the page is closed: the browser still delivers this (it can't send headers, so the body carries who we are). */
  leaveOnUnload() {
    if (!this.joined || this.stopped) return;
    const body = JSON.stringify({ kind: "leave", person: this.o.person, secret: this.o.secret });
    navigator.sendBeacon?.(this.url, new Blob([body], { type: "application/json" }));
  }

  /** Turns this person's microphone or camera on or off, and tells the others so their tile shows it. */
  setMedia(audio: boolean, video: boolean) {
    this.media = { audio, video };
    for (const t of this.o.local.getAudioTracks()) t.enabled = audio;
    for (const t of this.o.local.getVideoTracks()) t.enabled = video;
    if (this.joined) void this.post({ kind: "media", payload: this.media });
  }

  /** Swaps what everyone sees (camera ↔ shared screen) without reconnecting. */
  async replaceVideo(track: MediaStreamTrack | null) {
    for (const peer of this.peers.values()) {
      const video = peer.pc.getTransceivers().find((t) => t.receiver.track.kind === "video");
      await video?.sender.replaceTrack(track).catch(() => {});
    }
  }

  private async post(body: { kind: Kind; to?: string; payload?: unknown }) {
    const res = await fetch(this.url, { method: "POST", headers: this.headers, body: JSON.stringify(body) });
    if (res.status === 410 && !this.stopped) this.gone("ended");
    else if (res.status === 403 && !this.stopped && this.joined) this.gone("removed");
  }

  private gone(reason: GoneReason) {
    if (this.stopped) return;
    this.joined = false; // nothing to leave
    this.stop();
    this.o.onGone(reason);
  }

  private async poll() {
    if (this.stopped) return;
    try {
      const res = await fetch(`${this.url}?after=${this.lastId}`, { cache: "no-store", headers: this.headers });
      if (res.status === 410) return this.gone("ended");
      if (res.status === 403) return this.gone("removed");
      if (res.ok) {
        const data = (await res.json()) as {
          me: { state: string; kind: string };
          call: { status: string; backup: string | null };
          people: CallPerson[];
          signals: Signal[];
        };
        for (const p of data.people) this.names.set(p.id, p.name);
        this.o.onMeta({ state: data.me.state, kind: data.me.kind, status: data.call.status, backup: data.call.backup, people: data.people });
        if (data.call.status === "ended") return this.gone("ended");
        if (data.me.state === "denied") return this.gone("denied");
        if (data.me.state === "left") return this.gone("removed");
        if (data.me.state === "admitted" && !this.joined) {
          this.joined = true;
          await this.post({ kind: "join" });
          await this.post({ kind: "media", payload: this.media });
        }
        for (const s of data.signals) {
          this.lastId = Math.max(this.lastId, s.id);
          try {
            await this.handle(s);
          } catch (e) {
            console.warn("interview call:", (e as Error).message);
          }
        }
        // Someone who closed their page without saying goodbye drops off the list after a minute.
        const here = new Set(data.people.filter((p) => p.state === "admitted").map((p) => p.id));
        for (const id of [...this.peers.keys()]) if (!here.has(id)) this.close(id);
        this.emit();
      }
    } catch {
      // A network blip: the next poll catches up.
    }
    const settling = Date.now() - this.startedAt < 60_000 || [...this.peers.values()].some((p) => p.pc.connectionState !== "connected");
    if (!this.stopped) this.timer = setTimeout(() => void this.poll(), !this.joined ? 2000 : settling ? 1000 : 2500);
  }

  private async handle(s: Signal) {
    const from = s.from_person;
    if (s.kind === "ended") return this.gone("ended");
    if (s.kind === "denied") return this.gone("denied");
    if (!from || from === this.o.person) return;
    if (s.kind === "join") {
      if (s.payload.reply !== true) {
        // Someone (re)joined: start a fresh connection with them and tell them we're here.
        this.close(from);
        void this.post({ kind: "join", to: from, payload: { reply: true } });
        void this.post({ kind: "media", to: from, payload: this.media });
      }
      const peer = this.peers.get(from) ?? this.create(from);
      // In each pair, the person with the smaller id starts the connection, so exactly one side does.
      if (this.o.person < from && !peer.offered) await this.offer(from);
    } else if (s.kind === "offer") {
      const peer = this.peers.get(from) ?? this.create(from);
      if (peer.pc.signalingState !== "stable") {
        if (this.o.person < from) return; // both offered at once: ours wins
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
    } else if (s.kind === "media") {
      const peer = this.peers.get(from) ?? this.create(from);
      peer.audio = s.payload.audio !== false;
      peer.video = s.payload.video !== false;
    } else if (s.kind === "leave") {
      this.close(from);
    }
    this.emit();
  }

  private create(id: string): Peer {
    const pc = new RTCPeerConnection(ICE);
    const peer: Peer = { pc, stream: null, pending: [], offered: false, audio: true, video: true };
    for (const track of this.o.local.getTracks()) pc.addTrack(track, this.o.local);
    // Always offer to receive audio and video, even when this browser has no camera or microphone.
    if (this.o.local.getAudioTracks().length === 0) pc.addTransceiver("audio", { direction: "recvonly" });
    if (this.o.local.getVideoTracks().length === 0) pc.addTransceiver("video", { direction: "sendrecv" });
    pc.ontrack = (e) => {
      peer.stream = e.streams[0] ?? new MediaStream([e.track]);
      if (!e.streams[0]) peer.stream.addTrack(e.track);
      this.emit();
    };
    pc.onicecandidate = (e) => {
      if (e.candidate) void this.post({ kind: "candidate", to: id, payload: e.candidate.toJSON() });
    };
    pc.onconnectionstatechange = () => {
      this.emit();
      if (pc.connectionState === "failed" && this.o.person < id) void this.offer(id, true);
    };
    this.peers.set(id, peer);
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
  }

  private emit() {
    this.o.onTiles(
      [...this.peers.entries()].map(([id, p]) => ({
        id,
        name: this.names.get(id) ?? "Guest",
        stream: p.stream,
        audio: p.audio,
        video: p.video,
        connecting: p.pc.connectionState !== "connected",
      })),
    );
  }
}
