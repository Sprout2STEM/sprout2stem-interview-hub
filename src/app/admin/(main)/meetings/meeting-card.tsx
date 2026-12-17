"use client";

import { useState } from "react";
import { deleteMeetingAction, emailMeetingAction, endMeetingAction } from "./actions";
import { ConfirmSubmit } from "../times/confirm-submit";
import { Badge, Button, LinkButton } from "@/components/ui";

export interface MeetingView {
  id: string;
  title: string;
  url: string;
  when: string | null;
  agenda: string | null;
  open: boolean;
  inCall: number;
  waiting: number;
  ics: string;
  qr: string;
  google: string | null;
}

/** One meeting: its link and every way to share it, joining, and ending or deleting it. */
export function MeetingCard({ m }: { m: MeetingView }) {
  const [copied, setCopied] = useState(false);
  const [qr, setQr] = useState(false);
  const [emailing, setEmailing] = useState(false);
  const [to, setTo] = useState("");
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function send() {
    setBusy(true);
    const result = await emailMeetingAction(m.id, to).catch(() => ({ ok: false, error: "Couldn't reach the Hub. Try again." }));
    setBusy(false);
    setSaid(result.ok ? { ok: true, text: `Sent to ${to.trim()}.` } : { ok: false, text: result.error ?? "Couldn't send. Try again." });
    if (result.ok) setTo("");
  }

  return (
    <article data-meeting={m.id} className="card rounded-[var(--radius-panel)] p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[1.3rem]">{m.title}</h2>
          <p className="mt-0.5 text-sm text-ink-2">{m.when ?? "Any time"}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!m.open ? <Badge>Ended</Badge> : m.inCall > 0 ? <Badge tone="leaf">{m.inCall} in the call</Badge> : <Badge tone="pollen">Open</Badge>}
          {m.open && m.waiting > 0 && <Badge tone="pollen">{m.waiting} waiting</Badge>}
        </div>
      </div>
      {m.agenda && <p className="mt-3 whitespace-pre-line text-ink-2">{m.agenda}</p>}
      <p className="mt-3 rounded-[var(--radius-control)] border border-line bg-sunken px-3 py-2 font-mono text-sm break-all" data-meeting-link>{m.url}</p>

      {m.open && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <LinkButton href={`/admin/calls/${m.id}`}>Join</LinkButton>
          <Button type="button" variant="secondary" onClick={() => void navigator.clipboard?.writeText(m.url).then(() => setCopied(true)).catch(() => {})}>
            {copied ? "Copied" : "Copy link"}
          </Button>
          <Button type="button" variant="secondary" aria-expanded={emailing} onClick={() => setEmailing((e) => !e)}>Email it</Button>
          <Button type="button" variant="secondary" aria-expanded={qr} onClick={() => setQr((q) => !q)}>{qr ? "Hide QR code" : "QR code"}</Button>
          <a href={m.ics} download className="inline-flex min-h-11 items-center px-2 font-semibold">Add to calendar (.ics)</a>
          {m.google && <a href={m.google} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center px-2 font-semibold">Google Calendar</a>}
        </div>
      )}
      {m.open && emailing && (
        <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); void send(); }}>
          <label className="block min-w-60 flex-1">
            <span className="block text-sm font-semibold">Send the link to</span>
            <input type="email" required value={to} onChange={(e) => setTo(e.target.value)} placeholder="name@example.com" className="input-base mt-1.5" autoComplete="email" />
          </label>
          <Button type="submit" disabled={busy}>{busy ? "Sending…" : "Send"}</Button>
        </form>
      )}
      {said && <p role="status" className={`mt-2 text-sm font-semibold ${said.ok ? "text-leaf-dark" : "text-danger"}`}>{said.text}</p>}
      {m.open && qr && (
        <figure className="mt-4 inline-block rounded-[var(--radius-control)] bg-white p-3">
          {/* eslint-disable-next-line @next/next/no-img-element -- an SVG the Hub makes, no image service needed */}
          <img src={m.qr} alt={`QR code for ${m.title}`} width={200} height={200} className="block size-[200px]" />
          <figcaption className="mt-1 text-center text-xs text-[#0e1d1f]">Scan to join</figcaption>
        </figure>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-4">
        {m.open && <ConfirmSubmit action={endMeetingAction} fields={{ meeting: m.id }} label="End meeting" confirm="Yes, end it (the link stops working)" />}
        <ConfirmSubmit action={deleteMeetingAction} fields={{ meeting: m.id }} label="Delete" confirm="Yes, delete it" />
      </div>
    </article>
  );
}
