// The browser side of a Hub call (interviews and meetings). Browsers send audio and video straight to
// each other (WebRTC, a "mesh" of up to four people); /api/call/[id] only relays the short setup
// messages, and the database decides who may take part. Adapted from the Hub's earlier call (git
// 56aa379^, src/components/video-call.tsx).
//
// 2026-12-17 upgrades (free): the page waits on the server for news (a held request) instead of
// asking every two seconds, so people connect within a moment; a connection that drops is restarted
// after a few seconds; each person's signal strength is measured; two people get sharper video;
// the camera or microphone can be switched mid-call; hands go up; the team can mute everyone.

const ICE: RTCConfiguration = { iceServers: [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }] };

import type { ChatMessage } from "./chat";
import { bars, sendBitrate } from "./quality";
import { isReaction, type Reaction } from "./reactions";

type Kind = "join" | "offer" | "answer" | "candidate" | "leave" | "media" | "admitted" | "denied" | "ended" | "chat" | "mute";
interface Signal { id: number; from_person: string | null; kind: Kind; payload: Record<string, unknown> }
interface Peer {
  pc: RTCPeerConnection;
  stream: MediaStream | null;
  pending: RTCIceCandidateInit[];
  offered: boolean;
  audio: boolean;
  video: boolean;
  screen: boolean;
  /** When they raised their hand (ms), or null. */
  hand: number | null;
  bars: 0 | 1 | 2 | 3;
  /** The last packet counts, to measure loss between two readings. */
  lastRecv: number;
  lastLost: number;
  /** A dropped connection, given a moment before it is restarted. */
  dropTimer: ReturnType<typeof setTimeout> | null;
}

export interface RemoteTile {
  id: string;
  name: string;
  stream: MediaStream | null;
  audio: boolean;
  video: boolean;
  /** They are presenting their screen (shown whole, not cropped). */
  screen: boolean;
  connecting: boolean;
  /** Still not connected after 20 seconds: time to offer the backup link. */
  stuck: boolean;
  /** Their hand is up, since when (ms); null if not. */
  hand: number | null;
  /** Signal strength, 0 (not measured yet) to 3 (lib/call/quality.ts). */
  bars: 0 | 1 | 2 | 3;
}
export interface CallPerson { id: string; name: string; kind: "team" | "applicant" | "guest"; state: "waiting" | "admitted" }
export interface CallMeta { state: string; kind: string; status: string; backup: string | null; people: CallPerson[]; locked: boolean; callKind: "interview" | "meeting" }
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
  /** A chat message from someone else in the call. */
  onChat?: (message: ChatMessage) => void;
  /** A reaction from someone else in the call (lib/call/reactions.ts). */
  onReaction?: (r: { from: string; name: string; reaction: Reaction }) => void;
  /** The team muted everyone: this page should turn its microphone off. */
  onMuted?: () => void;
}

const STUCK_AFTER_MS = 20_000;
const MAX_RETRIES = 5;
/** A connection that drops is given this long to come back by itself before it is restarted. */
const RESTART_AFTER_MS = 4_000;
const STATS_EVERY_MS = 2_000;

/** A tiny black picture sent when there is no camera, so a screen can be shared later without reconnecting. */
function blankVideoTrack(): MediaStreamTrack | null {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 16;
  canvas.getContext("2d")?.fillRect(0, 0, 16, 16);
  return canvas.captureStream(1).getVideoTracks()[0] ?? null;
}

export class CallSession {
  private peers = new Map<string, Peer>();
  private waitingSince = new Map<string, number>();
  private retries = new Map<string, number>();
  /** Messages go out one at a time, so they arrive in the order they were made. */
  private outbox: Promise<void> = Promise.resolve();
  /** The shared screen while presenting; otherwise the camera (or a blank picture) is sent. */
  private screenTrack: MediaStreamTrack | null = null;
  private cameraTrack: MediaStreamTrack | null;
  private names = new Map<string, string>();
  private lastId = 0;
  private stamp = "";
  private timer: ReturnType<typeof setTimeout> | null = null;
  private statsTimer: ReturnType<typeof setInterval> | null = null;
  private held: AbortController | null = null;
  private stopped = false;
  private joined = false;
  private media: { audio: boolean; video: boolean; screen: boolean; hand: boolean };

  constructor(private readonly o: CallSessionOptions) {
    this.media = { audio: o.audio, video: o.video, screen: false, hand: false };
    this.cameraTrack = o.local.getVideoTracks()[0] ?? blankVideoTrack();
  }

  private get url() {
    return `/api/call/${this.o.callId}`;
  }

  private get headers() {
    return { "Content-Type": "application/json", "x-call-person": this.o.person, "x-call-secret": this.o.secret };
  }

  start() {
    void this.poll();
    this.statsTimer = setInterval(() => void this.measure(), STATS_EVERY_MS);
  }

  stop() {
    if (this.stopped) return;
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    if (this.statsTimer) clearInterval(this.statsTimer);
    this.held?.abort();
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
    const screen = this.screenTrack !== null;
    this.media = { ...this.media, audio, video: video || screen, screen };
    for (const t of this.o.local.getAudioTracks()) t.enabled = audio;
    for (const t of this.o.local.getVideoTracks()) t.enabled = video;
    if (this.joined) void this.post({ kind: "media", payload: this.media });
  }

  /** Raises or lowers this person's hand, for everyone to see. */
  setHand(up: boolean) {
    this.media = { ...this.media, hand: up };
    if (this.joined) void this.post({ kind: "media", payload: this.media });
  }

  /** Shows everyone this screen instead of the camera, or (null) goes back to the camera. No reconnecting. */
  async present(screen: MediaStreamTrack | null) {
    this.screenTrack = screen;
    const outgoing = screen ?? this.cameraTrack;
    for (const peer of this.peers.values()) {
      const sender = peer.pc.getSenders().find((x) => x.track?.kind === "video");
      await sender?.replaceTrack(outgoing).catch(() => {});
    }
  }

  /**
   * Swaps in a new camera or microphone (the page made the track): everyone gets it at once, with no
   * reconnecting. The old track is stopped. While presenting, a new camera waits until the screen stops.
   */
  async useTrack(track: MediaStreamTrack, { keepOld = false }: { keepOld?: boolean } = {}) {
    const old = track.kind === "audio" ? this.o.local.getAudioTracks()[0] : this.o.local.getVideoTracks()[0];
    if (old && old !== track) {
      this.o.local.removeTrack(old);
      if (!keepOld) old.stop(); // kept: the camera still feeding the background blur
    }
    this.o.local.addTrack(track);
    track.enabled = track.kind === "audio" ? this.media.audio : this.media.video;
    if (track.kind === "video") this.cameraTrack = track;
    if (track.kind === "video" && this.screenTrack) return;
    for (const peer of this.peers.values()) {
      const sender = peer.pc.getSenders().find((x) => x.track?.kind === track.kind)
        ?? peer.pc.getTransceivers().find((t) => t.receiver.track.kind === track.kind)?.sender;
      await sender?.replaceTrack(track).catch(() => {});
    }
  }

  /** Sends a reaction to everyone in the call, with the current camera/microphone status. */
  sendReaction(reaction: Reaction) {
    if (!this.joined || this.stopped) return;
    void this.post({ kind: "media", payload: { ...this.media, reaction } });
  }

  /** Sends a chat message to everyone in the call. "slow" means too many in a minute. */
  async sendChat(text: string): Promise<"ok" | "slow" | "failed"> {
    if (!this.joined || this.stopped) return "failed";
    try {
      const res = await fetch(this.url, { method: "POST", headers: this.headers, body: JSON.stringify({ kind: "chat", payload: { text } }) });
      if (res.status === 410) this.gone("ended");
      if (res.status === 429) return "slow";
      return res.ok ? "ok" : "failed";
    } catch {
      return "failed";
    }
  }

  private post(body: { kind: Kind; to?: string; payload?: unknown }): Promise<void> {
    this.outbox = this.outbox.then(async () => {
      try {
        const res = await fetch(this.url, { method: "POST", headers: this.headers, body: JSON.stringify(body), keepalive: body.kind === "leave" });
        if (res.status === 410) this.gone("ended");
        else if (res.status === 403 && this.joined) this.gone("removed");
      } catch {
        // A network blip: a lost setup message shows up as a failed connection, which is retried.
      }
    });
    return this.outbox;
  }

  private gone(reason: GoneReason) {
    if (this.stopped) return;
    this.joined = false; // nothing to leave
    this.stop();
    this.o.onGone(reason);
  }

  /** Asks the relay for news and waits there (up to 20 s) until there is some, then asks again straight away. */
  private async poll() {
    if (this.stopped) return;
    let pause = 120;
    try {
      this.held = new AbortController();
      const q = new URLSearchParams({ after: String(this.lastId), wait: "1", stamp: this.stamp });
      const res = await fetch(`${this.url}?${q}`, { cache: "no-store", headers: this.headers, signal: this.held.signal });
      if (res.status === 410) return this.gone("ended");
      if (res.status === 403) return this.gone("removed");
      if (res.ok) {
        const data = (await res.json()) as {
          me: { state: string; kind: string };
          call: { status: string; backup: string | null; locked?: boolean; kind?: string };
          people: CallPerson[];
          signals: Signal[];
          stamp?: string;
        };
        this.stamp = data.stamp ?? "";
        for (const p of data.people) this.names.set(p.id, p.name);
        this.o.onMeta({
          state: data.me.state, kind: data.me.kind, status: data.call.status, backup: data.call.backup, people: data.people,
          locked: data.call.locked === true, callKind: data.call.kind === "meeting" ? "meeting" : "interview",
        });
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
            console.warn("call:", (e as Error).message);
          }
        }
        // Someone who closed their page without saying goodbye drops off the list after a minute.
        const here = new Set(data.people.filter((p) => p.state === "admitted").map((p) => p.id));
        for (const id of [...this.peers.keys()]) if (!here.has(id)) this.close(id);
        this.emit();
      } else pause = 1000;
    } catch {
      pause = 1000; // a network blip (or the page stopping the call): the next request catches up
    }
    if (!this.stopped) this.timer = setTimeout(() => void this.poll(), pause);
  }

  private async handle(s: Signal) {
    const from = s.from_person;
    if (s.kind === "ended") return this.gone("ended");
    if (s.kind === "denied") return this.gone("denied");
    if (s.kind === "mute") {
      // The page turns its own microphone off (keeping its camera as chosen); without one listening, just the mic.
      if (s.payload.except !== this.o.person && this.media.audio) {
        if (this.o.onMuted) this.o.onMuted();
        else for (const t of this.o.local.getAudioTracks()) t.enabled = false;
      }
      return;
    }
    if (!from || from === this.o.person) return;
    if (s.kind === "chat") {
      const text = typeof s.payload.text === "string" ? s.payload.text : "";
      if (text) this.o.onChat?.({ id: String(s.id), from, name: this.names.get(from) ?? "Guest", text, at: Date.now(), mine: false });
      return;
    }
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
      peer.screen = s.payload.screen === true;
      const hand = s.payload.hand === true;
      if (hand && peer.hand === null) peer.hand = Date.now();
      if (!hand) peer.hand = null;
      if (isReaction(s.payload.reaction)) this.o.onReaction?.({ from, name: this.names.get(from) ?? "Guest", reaction: s.payload.reaction });
    } else if (s.kind === "leave") {
      this.close(from);
    }
    this.emit();
  }

  private create(id: string): Peer {
    const pc = new RTCPeerConnection(ICE);
    const peer: Peer = { pc, stream: null, pending: [], offered: false, audio: true, video: true, screen: false, hand: null, bars: 0, lastRecv: 0, lastLost: 0, dropTimer: null };
    if (!this.waitingSince.has(id)) this.waitingSince.set(id, Date.now());
    const mic = this.o.local.getAudioTracks()[0];
    if (mic) pc.addTrack(mic, this.o.local);
    else pc.addTransceiver("audio", { direction: "recvonly" }); // no microphone: still hear the others
    const picture = this.screenTrack ?? this.cameraTrack;
    if (picture) pc.addTrack(picture, this.o.local);
    pc.ontrack = (e) => {
      // One stream per person, whatever order their sound and picture arrive in.
      const earlier = peer.stream?.getTracks().filter((t) => t !== e.track) ?? [];
      peer.stream = new MediaStream([...earlier, e.track]);
      this.emit();
    };
    pc.onicecandidate = (e) => {
      if (e.candidate) void this.post({ kind: "candidate", to: id, payload: e.candidate.toJSON() });
    };
    pc.onconnectionstatechange = () => {
      if (this.peers.get(id) !== peer) return;
      if (pc.connectionState === "connected") {
        this.waitingSince.delete(id);
        this.retries.delete(id);
        if (peer.dropTimer) clearTimeout(peer.dropTimer);
        peer.dropTimer = null;
        this.tune();
      } else if (pc.connectionState === "disconnected" && !peer.dropTimer) {
        // Wi-Fi hiccups often heal by themselves; if not, find a new route without starting over.
        peer.dropTimer = setTimeout(() => {
          peer.dropTimer = null;
          if (this.peers.get(id) === peer && pc.connectionState === "disconnected" && this.o.person < id) void this.offer(id, true);
        }, RESTART_AFTER_MS);
      } else if (pc.connectionState === "failed") {
        this.reconnect(id);
      }
      this.emit();
    };
    this.peers.set(id, peer);
    return peer;
  }

  /** Sharper video when it's just two people; less to each copy when three or four share the connection. */
  private tune() {
    const max = sendBitrate(this.peers.size + 1);
    for (const peer of this.peers.values()) {
      const sender = peer.pc.getSenders().find((x) => x.track?.kind === "video");
      if (!sender || peer.pc.connectionState !== "connected") continue;
      const params = sender.getParameters();
      if (!params.encodings?.length) continue;
      if (params.encodings[0]!.maxBitrate === max) continue;
      params.encodings[0]!.maxBitrate = max;
      void sender.setParameters(params).catch(() => {});
    }
  }

  /** Reads each connection's round trip and lost packets, for the signal bars. */
  private async measure() {
    let changed = false;
    for (const peer of this.peers.values()) {
      if (peer.pc.connectionState !== "connected") continue;
      try {
        const report = await peer.pc.getStats();
        let rtt: number | null = null;
        let recv = 0;
        let lost = 0;
        report.forEach((r: { type: string; state?: string; nominated?: boolean; currentRoundTripTime?: number; packetsReceived?: number; packetsLost?: number }) => {
          if (r.type === "candidate-pair" && r.state === "succeeded" && r.nominated && typeof r.currentRoundTripTime === "number") rtt = r.currentRoundTripTime * 1000;
          if (r.type === "inbound-rtp") {
            recv += r.packetsReceived ?? 0;
            lost += Math.max(0, r.packetsLost ?? 0);
          }
        });
        const dRecv = recv - peer.lastRecv;
        const dLost = lost - peer.lastLost;
        peer.lastRecv = recv;
        peer.lastLost = lost;
        const lossPct = dRecv + dLost > 0 ? (dLost / (dRecv + dLost)) * 100 : null;
        const next = bars({ rttMs: rtt, lossPct });
        if (next !== peer.bars) {
          peer.bars = next;
          changed = true;
        }
      } catch {
        // Closed while measuring.
      }
    }
    if (changed) this.emit();
  }

  /** The connection failed: start over with that person, a few times at most. */
  private reconnect(id: string) {
    const tries = (this.retries.get(id) ?? 0) + 1;
    this.retries.set(id, tries);
    if (tries > MAX_RETRIES || this.stopped) return;
    this.close(id);
    this.create(id);
    void this.post({ kind: "join", to: id });
  }

  private async offer(id: string, iceRestart = false) {
    const peer = this.peers.get(id);
    if (!peer || this.stopped) return;
    peer.offered = true;
    await peer.pc.setLocalDescription(await peer.pc.createOffer({ iceRestart }));
    void this.post({ kind: "offer", to: id, payload: peer.pc.localDescription!.toJSON() });
  }

  private async flush(peer: Peer) {
    for (const c of peer.pending.splice(0)) await peer.pc.addIceCandidate(c).catch(() => {});
  }

  private close(id: string) {
    const peer = this.peers.get(id);
    if (!peer) return;
    this.peers.delete(id);
    if (peer.dropTimer) clearTimeout(peer.dropTimer);
    peer.pc.onconnectionstatechange = peer.pc.onicecandidate = peer.pc.ontrack = null;
    peer.pc.close();
    this.tune();
  }

  private emit() {
    this.o.onTiles(
      [...this.peers.entries()].map(([id, p]) => ({
        id,
        name: this.names.get(id) ?? "Guest",
        stream: p.stream,
        audio: p.audio,
        video: p.video,
        screen: p.screen,
        connecting: p.pc.connectionState !== "connected",
        stuck: p.pc.connectionState !== "connected" && Date.now() - (this.waitingSince.get(id) ?? Date.now()) > STUCK_AFTER_MS,
        hand: p.hand,
        bars: p.bars,
      })),
    );
  }
}
