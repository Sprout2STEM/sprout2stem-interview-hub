"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { bookSlotAction, cancelBookingAction } from "../../actions";
import { Bloom } from "@/components/bloom";
import { Petals } from "@/components/fx/petals";
import { Ink } from "@/components/ink";
import { Alert, Button, EmptyState, Panel } from "@/components/ui";
import { groupByDay, type Part } from "@/lib/booking/day-parts";
import { dayKey, formatSlot, formatSlotDay, formatSlotRange, formatSlotTime, zoneName } from "@/lib/booking/time";
import { glide } from "@/lib/physics/motion";

export interface FreeSlot { id: string; start: string; end: string }
export interface BookedView { start: string; end: string; callUrl: string | null; calendarUrl: string; canChange: boolean; past: boolean }

const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
/** Plays a one-off animation class again from the start (globals.css: chip-pop, nudge-left/right, ticket-land). */
function replay(el: Element | null | undefined, name: string) {
  if (!el) return;
  el.classList.remove(name);
  void (el as HTMLElement).offsetWidth;
  el.classList.add(name);
  el.addEventListener("animationend", () => el.classList.remove(name), { once: true });
}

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
  // The day open in the strip (the first one until they pick), and the ticket, brought into view when it appears.
  const [openDay, setOpenDay] = useState<string | null>(null);
  const ticketRef = useRef<HTMLElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const flyFrom = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!chosen) return;
    const still = reduced();
    ticketRef.current?.scrollIntoView({ block: "nearest", behavior: still ? "auto" : "smooth" });
    // The picked time pops, its neighbours are nudged aside, and the time flies in an arc to the ticket.
    const chip = flyFrom.current;
    flyFrom.current = null;
    const ticket = ticketRef.current;
    if (still || !chip || !ticket) return;
    replay(chip, "chip-pop");
    const li = chip.closest("li");
    replay(li?.previousElementSibling?.querySelector(".time-chip"), "nudge-left");
    replay(li?.nextElementSibling?.querySelector(".time-chip"), "nudge-right");
    const from = chip.getBoundingClientRect();
    const flyer = document.createElement("span");
    flyer.className = "time-flyer";
    flyer.setAttribute("aria-hidden", "true");
    flyer.textContent = chip.childNodes[0]?.textContent ?? chip.textContent;
    document.body.append(flyer);
    const fw = flyer.offsetWidth, fh = flyer.offsetHeight;
    const sx = from.left + from.width / 2 - fw / 2, sy = from.top + from.height / 2 - fh / 2;
    const t0 = performance.now();
    let frame = 0;
    const fly = (now: number) => {
      const p = Math.min(1, (now - t0) / 650);
      const to = ticket.getBoundingClientRect(); // the ticket may still be scrolling into view
      const tx = to.left + 24, ty = to.top + 18;
      // Thrown up and over: across at an even pace, a parabola up then down onto the ticket.
      const x = sx + (tx - sx) * p;
      const y = sy + (ty - sy) * p * p - 90 * 4 * p * (1 - p);
      flyer.style.setProperty("--fx", `${x.toFixed(1)}px`);
      flyer.style.setProperty("--fy", `${y.toFixed(1)}px`);
      if (p < 1) frame = requestAnimationFrame(fly);
      else {
        flyer.remove();
        replay(ticket, "ticket-land");
        ticket.dataset.landed = "true";
      }
    };
    frame = requestAnimationFrame(fly);
    return () => {
      cancelAnimationFrame(frame);
      flyer.remove();
    };
  }, [chosen]);

  // The day strip can be dragged with a mouse and thrown: it glides, slows with friction and settles
  // with a day at its edge. A drag never counts as a click. Touch keeps the phone's own scrolling.
  const showingStrip = !(booked && !changing) && slots.length > 0;
  useEffect(() => {
    const strip = stripRef.current;
    if (!strip || !showingStrip) return;
    let down = false, dragged = false, moved = 0, lastX = 0, lastT = 0, v = 0, frame = 0, last = 0;
    let snapTo: number | null = null;
    const stop = () => {
      cancelAnimationFrame(frame);
      frame = 0;
      last = 0;
      snapTo = null;
      delete strip.dataset.gliding;
    };
    const nearestEdge = () => {
      const base = strip.getBoundingClientRect().left - strip.scrollLeft;
      const edges = Array.from(strip.children).map((c) => (c as HTMLElement).getBoundingClientRect().left - base - 4);
      const max = strip.scrollWidth - strip.clientWidth;
      const best = edges.reduce((a, b) => (Math.abs(b - strip.scrollLeft) < Math.abs(a - strip.scrollLeft) ? b : a), 0);
      return Math.max(0, Math.min(max, best));
    };
    const tick = (now: number) => {
      const dt = last ? Math.min((now - last) / 1000, 0.1) : 1 / 60;
      last = now;
      if (snapTo === null) {
        strip.scrollLeft += v * dt;
        v = glide(v, dt);
        if (Math.abs(v) < 40) snapTo = nearestEdge();
      } else {
        const next = strip.scrollLeft + (snapTo - strip.scrollLeft) * (1 - Math.exp(-dt * 12));
        if (Math.abs(snapTo - next) < 0.6) {
          strip.scrollLeft = snapTo;
          return stop();
        }
        strip.scrollLeft = next;
      }
      frame = requestAnimationFrame(tick);
    };
    const swallow = (e: Event) => {
      e.stopPropagation();
      e.preventDefault();
    };
    const onDown = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || e.button !== 0) return;
      stop();
      down = true;
      dragged = false;
      moved = 0;
      v = 0;
      lastX = e.clientX;
      lastT = performance.now();
    };
    const onMove = (e: PointerEvent) => {
      if (!down) return;
      const now = performance.now();
      const dx = e.clientX - lastX;
      const dt = Math.max(1, now - lastT) / 1000;
      lastX = e.clientX;
      lastT = now;
      moved += Math.abs(dx);
      if (!dragged && moved > 6) {
        dragged = true;
        strip.dataset.dragging = "";
        strip.setPointerCapture(e.pointerId);
      }
      if (!dragged) return;
      strip.scrollLeft -= dx;
      v += (-dx / dt - v) * 0.4;
    };
    const onUp = (e: PointerEvent) => {
      if (!down) return;
      down = false;
      if (!dragged) return;
      delete strip.dataset.dragging;
      if (strip.hasPointerCapture(e.pointerId)) strip.releasePointerCapture(e.pointerId);
      strip.addEventListener("click", swallow, { capture: true, once: true });
      window.setTimeout(() => strip.removeEventListener("click", swallow, { capture: true }), 0);
      if (performance.now() - lastT > 80) v = 0;
      if (reduced()) return;
      strip.dataset.gliding = "";
      if (Math.abs(v) < 60) snapTo = nearestEdge();
      frame = requestAnimationFrame(tick);
    };
    strip.addEventListener("pointerdown", onDown);
    strip.addEventListener("pointermove", onMove);
    strip.addEventListener("pointerup", onUp);
    strip.addEventListener("pointercancel", onUp);
    strip.addEventListener("wheel", stop, { passive: true });
    return () => {
      stop();
      strip.removeEventListener("pointerdown", onDown);
      strip.removeEventListener("pointermove", onMove);
      strip.removeEventListener("pointerup", onUp);
      strip.removeEventListener("pointercancel", onUp);
      strip.removeEventListener("wheel", stop);
    };
  }, [showingStrip]);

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
          {justBooked && !booked.past && <><Bloom className="booking-bloom h-14 w-12" /><Petals clover={14} /></>}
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
  // A strip of days; the open day's times in morning, afternoon and evening; a ticket to confirm.
  const days = groupByDay(slots, timezone);
  const day = days.find((d) => d.key === openDay) ?? days[0];
  const soonest = slots[0];
  const choose = (s: FreeSlot) => {
    setOpenDay(dayKey(new Date(s.start), timezone));
    setChosen(s);
  };

  return (
    <div className="min-w-0 space-y-6">
      <div>
        <h1 className="text-[1.875rem] leading-tight sm:text-[2.25rem]"><Ink>{changing ? "Pick a new time" : `Pick a time for your interview, ${firstName}`}</Ink></h1>
        <p className="mt-2 text-ink-2">
          Times are in {zoneName(timezone)}{myZone !== timezone ? `, with your time beside each one` : ""}. Interviews are online: you&apos;ll get a link to join.
        </p>
      </div>
      {error && <Alert tone="danger">{error}</Alert>}

      {!day ? (
        <EmptyState title="No interview times are free right now.">
          Check back here later: the link to this page is in your email.
        </EmptyState>
      ) : (
        <>
          {soonest && (
            <button type="button" onClick={() => choose(soonest)} className="soonest">
              <PartIcon part="soonest" />
              <span>Soonest free time: {formatSlotDay(new Date(soonest.start), timezone)}, {formatSlotTime(new Date(soonest.start), timezone)}</span>
            </button>
          )}

          <div className="day-strip-frame">
          <div ref={stripRef} role="group" aria-label="Days" className="day-strip">
            {days.map((d) => {
              const first = new Date(d.slots[0]!.start);
              const n = d.slots.length;
              return (
                <button key={d.key} type="button" aria-pressed={d.key === day.key} className="day-card"
                  onClick={() => { setOpenDay(d.key); setChosen(null); }}>
                  <span className="sr-only">{formatSlotDay(first, timezone)}, {n} free {n === 1 ? "time" : "times"}</span>
                  <span aria-hidden="true" className="day-card-weekday">{shortDay(first, timezone, { weekday: "short" })}</span>
                  <span aria-hidden="true" className="day-card-date">{shortDay(first, timezone, { month: "short", day: "numeric" })}</span>
                  <span aria-hidden="true" className="day-card-count">{n} {n === 1 ? "time" : "times"}</span>
                </button>
              );
            })}
          </div>
          </div>

          <section key={day.key} aria-label={formatSlotDay(new Date(day.slots[0]!.start), timezone)} className="day-times card rounded-[var(--radius-panel)] px-5 py-2 sm:px-6">
            <h2 className="sr-only">{formatSlotDay(new Date(day.slots[0]!.start), timezone)}</h2>
            {day.parts.map((p) => (
              <div key={p.part} className="part-row">
                <h3 className="part-name">
                  <PartIcon part={p.part} />
                  <span>{PART_NAMES[p.part]}</span>{" "}
                  <span className="part-count">{p.slots.length} free</span>
                </h3>
                <ul className="part-times">
                  {p.slots.map((s) => (
                    <li key={s.id}>
                      <button type="button" aria-pressed={chosen?.id === s.id} onClick={(ev) => { flyFrom.current = ev.currentTarget; setChosen(s); }} className="time-chip">
                        {formatSlotTime(new Date(s.start), timezone)}
                        {local(s.start) && <span className="time-chip-local">your time {local(s.start)}</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </section>

          {chosen && (
            <section ref={ticketRef} key={chosen.id} aria-label="Your ticket" className="ticket">
              <div className="ticket-main">
                <p className="chapter-label">Admit one · Sprout2STEM interview</p>
                <p className="mt-3 font-serif text-[1.6rem] leading-tight sm:text-[1.9rem]">{formatSlotDay(new Date(chosen.start), timezone)}</p>
                <p className="mt-1 text-[1.05rem] font-bold">{formatSlotRange(new Date(chosen.start), new Date(chosen.end), timezone)}, {zoneName(timezone)}</p>
                <p className="mt-1 text-ink-2">
                  {Math.round((new Date(chosen.end).getTime() - new Date(chosen.start).getTime()) / 60000)} minutes, online
                  {local(chosen.start) && <> · {local(chosen.start)} your time</>}
                </p>
              </div>
              <div className="ticket-stub">
                <Button className="squash" onClick={() => run(() => bookSlotAction(requestId, bookingKey, chosen.id), () => setJustBooked(true))} disabled={pending}>
                  {pending ? "Booking…" : "Book this time"}
                </Button>
                <Button variant="quiet" onClick={() => setChosen(null)} disabled={pending}>Pick another</Button>
              </div>
            </section>
          )}
        </>
      )}

      {changing && <Button variant="quiet" onClick={() => setChanging(false)}>Keep my current time</Button>}
    </div>
  );
}

const PART_NAMES = { morning: "Morning", afternoon: "Afternoon", evening: "Evening" } as const;

/** "Sun" or "Dec 13" in the chapter's time zone, for the day cards. */
function shortDay(at: Date, tz: string, parts: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: tz, ...parts }).format(at);
}

/** A small line icon: a rising sun, the sun, the moon, or a spark for the soonest time. */
function PartIcon({ part }: { part: Part | "soonest" }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" className="part-icon">
      {part === "morning" && <><path d="M4 17h16M7 17a5 5 0 0 1 10 0" /><path d="M12 7v3M5.6 10.6l1.8 1.4M18.4 10.6l-1.8 1.4" /></>}
      {part === "afternoon" && <><circle cx="12" cy="12" r="4" /><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4" /></>}
      {part === "evening" && <path d="M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5Z" />}
      {part === "soonest" && <path d="M13 3 5 13.5h6L10 21l8-10.5h-6L13 3Z" />}
    </svg>
  );
}
