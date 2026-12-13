"use client";

import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore, useTransition } from "react";
import { bookSlotAction, cancelBookingAction } from "../../actions";
import { Bloom } from "@/components/bloom";
import { Petals } from "@/components/fx/petals";
import { Ink } from "@/components/ink";
import { Alert, Button, EmptyState, Panel } from "@/components/ui";
import { dayKey, formatSlot, formatSlotDay, formatSlotTime, zoneName } from "@/lib/booking/time";

export interface FreeSlot { id: string; start: string; end: string }
export interface BookedView { start: string; end: string; callUrl: string | null; calendarUrl: string; canChange: boolean; past: boolean }

const pill = "inline-flex min-h-11 items-center justify-center rounded-full px-5 font-semibold no-underline transition-colors";

// The applicant's own time zone, read in the browser (the server only knows the chapter's).
const noChange = () => () => {};
const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

export function BookingPicker({ requestId, bookingKey, firstName, timezone, booked, slots }: {
  requestId: string; bookingKey: string; firstName: string; timezone: string; booked: BookedView | null; slots: FreeSlot[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [chosen, setChosen] = useState<FreeSlot | null>(null);
  const [changing, setChanging] = useState(false);
  const [askCancel, setAskCancel] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // True right after they book here, so the flower grows once (not on later visits).
  const [justBooked, setJustBooked] = useState(false);
  const myZone = useSyncExternalStore(noChange, browserZone, () => timezone);
  const local = (iso: string) => (myZone !== timezone ? formatSlotTime(new Date(iso), myZone) : null);

  const run = (work: () => Promise<{ ok: true } | { ok: false; error: string }>, then?: () => void) =>
    startTransition(async () => {
      setError(null);
      const result = await work();
      if (!result.ok) {
        setError(result.error);
        setChosen(null);
        router.refresh(); // show what's free now
        return;
      }
      setChosen(null);
      setChanging(false);
      then?.();
      setAskCancel(false);
      router.refresh();
    });

  // ───────────── Booked ─────────────
  if (booked && !changing) {
    const start = new Date(booked.start);
    const end = new Date(booked.end);
    return (
      <div className="space-y-5">
        <div className="flex items-end gap-3">
          {justBooked && !booked.past && <><Bloom className="booking-bloom h-14 w-12" /><Petals /></>}
          <h1 className="text-[1.875rem] leading-tight sm:text-[2.25rem]"><Ink>{booked.past ? "Your interview has passed" : "Your interview is booked"}</Ink></h1>
        </div>
        <Panel>
          <p className="text-lg font-semibold">{formatSlot(start, end, timezone)}</p>
          <p className="mt-1 text-ink-2">
            {zoneName(timezone)}{local(booked.start) ? ` · your time: ${local(booked.start)}` : ""}
          </p>
          {!booked.past && (
            <>
              <div className="mt-5 flex flex-wrap gap-3">
                {booked.callUrl && <a href={booked.callUrl} className={`${pill} bg-sun text-amber-ink hover:bg-[#f5c86f]`}>Join your interview</a>}
                <a href={booked.calendarUrl} target="_blank" rel="noopener noreferrer" className={`${pill} border border-line-mid bg-surface text-ink hover:bg-sunken`}>Add to Google Calendar</a>
              </div>
              <p className="mt-4 text-sm text-ink-3">The interview link opens 10 minutes before the start. It&apos;s also in your email.</p>
            </>
          )}
        </Panel>
        {error && <Alert tone="danger">{error}</Alert>}
        {!booked.past && (booked.canChange ? (
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="secondary" onClick={() => setChanging(true)} disabled={pending}>Change time</Button>
            {askCancel ? (
              <>
                <Button variant="danger" onClick={() => run(() => cancelBookingAction(requestId, bookingKey))} disabled={pending}>
                  {pending ? "Cancelling…" : "Yes, cancel my interview"}
                </Button>
                <Button variant="quiet" onClick={() => setAskCancel(false)}>Keep it</Button>
              </>
            ) : (
              <Button variant="quiet" onClick={() => setAskCancel(true)}>Cancel</Button>
            )}
          </div>
        ) : (
          <p className="text-ink-2">Your interview has started, so it can&apos;t be changed here. If something has come up, reply to your confirmation email.</p>
        ))}
      </div>
    );
  }

  // ───────────── Picking a time ─────────────
  const days = new Map<string, FreeSlot[]>();
  for (const s of slots) days.set(dayKey(new Date(s.start), timezone), [...(days.get(dayKey(new Date(s.start), timezone)) ?? []), s]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[1.875rem] leading-tight sm:text-[2.25rem]"><Ink>{changing ? "Pick a new time" : `Pick a time for your interview, ${firstName}`}</Ink></h1>
        <p className="mt-2 text-ink-2">
          Times are in {zoneName(timezone)}{myZone !== timezone ? `, with your time beside each one` : ""}. Interviews are online: you&apos;ll get a link to join.
        </p>
      </div>
      {error && <Alert tone="danger">{error}</Alert>}

      {chosen ? (
        <Panel>
          <p className="text-lg">Book <strong>{formatSlot(new Date(chosen.start), new Date(chosen.end), timezone)}</strong>?</p>
          {local(chosen.start) && <p className="mt-1 text-ink-2">That&apos;s {local(chosen.start)} your time.</p>}
          <div className="mt-4 flex flex-wrap gap-3">
            <Button onClick={() => run(() => bookSlotAction(requestId, bookingKey, chosen.id), () => setJustBooked(true))} disabled={pending}>
              {pending ? "Booking…" : "Book this time"}
            </Button>
            <Button variant="quiet" onClick={() => setChosen(null)} disabled={pending}>Pick another</Button>
          </div>
        </Panel>
      ) : days.size === 0 ? (
        <EmptyState title="No interview times are free right now.">
          Check back here later: the link to this page is in your email.
        </EmptyState>
      ) : (
        [...days.values()].map((daySlots) => (
          <section key={daySlots[0]!.id} className="card rounded-[var(--radius-panel)] p-5" aria-label={formatSlotDay(new Date(daySlots[0]!.start), timezone)}>
            <h2 className="text-lg">{formatSlotDay(new Date(daySlots[0]!.start), timezone)}</h2>
            <div className="mt-2 flex flex-wrap gap-2">
              {daySlots.map((s) => (
                <button key={s.id} type="button" onClick={() => setChosen(s)}
                  className="min-h-11 rounded-full border border-line-mid bg-surface px-5 py-2 text-left font-bold text-leaf-dark transition-colors hover:border-leaf hover:bg-leaf-tint">
                  {formatSlotTime(new Date(s.start), timezone)}
                  {local(s.start) && <span className="block text-xs font-normal text-ink-3">your time {local(s.start)}</span>}
                </button>
              ))}
            </div>
          </section>
        ))
      )}

      {changing && <Button variant="quiet" onClick={() => setChanging(false)}>Keep my current time</Button>}
    </div>
  );
}
