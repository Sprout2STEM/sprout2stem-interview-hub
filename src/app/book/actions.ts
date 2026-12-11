"use server";

import { randomUUID } from "node:crypto";
import { allow } from "@/lib/auth/rate-limit";
import { bookingHash, bookingUrl } from "@/lib/booking/keys";
import { adminRequestUrl, queueEmails, teamAddresses } from "@/lib/booking/notify";
import { formatSlot, googleCalendarUrl, zoneName } from "@/lib/booking/time";
import { inviteHash, inviteKey, inviteUrl } from "@/lib/call/keys";
import { defaultChapterId, withApplicant } from "@/lib/db/context";
import { sendQueuedSoon } from "@/lib/email/notify-team";
import { bookingConfirmed, bookingToTeam } from "@/lib/email/templates";
import { formatReference } from "@/lib/open-requests/reference";
import { clientKey } from "@/lib/request";

export type BookingResult = { ok: true } | { ok: false; error: string };

interface Info { first_name: string; last_name: string; email: string; reference: string; slot_id: string | null; starts_at: Date | null; ends_at: Date | null; timezone: string }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const KEY = /^[\w-]{20,100}$/;

function refusal(e: unknown): string {
  const m = (e as Error).message ?? "";
  if (m.includes("taken")) return "That time was just taken. Pick another.";
  if (m.includes("gone")) return "That time is no longer available. Pick another.";
  if (m.includes("too_late")) return m.includes("change") || m.includes("cancel")
    ? "Your interview is less than 2 hours away, so it can't be changed here. Reply to your confirmation email instead."
    : "That time is too soon to book. Pick a later one.";
  if (m.includes("not_authorized")) return "This booking link doesn't work. Use the link from your email.";
  return "Something went wrong. Please try again.";
}

async function guard(requestId: string, key: string): Promise<string | null> {
  if (!UUID.test(requestId) || !KEY.test(key)) return "This booking link doesn't work. Use the link from your email.";
  if (!(await allow(`book:${await clientKey()}`, 30, 600))) return "Too many tries from this device. Wait a few minutes and try again.";
  return null;
}

/** Books (or moves to) a time, and emails the applicant and the team. */
export async function bookSlotAction(requestId: string, key: string, slotId: string): Promise<BookingResult> {
  const problem = await guard(requestId, key);
  if (problem) return { ok: false, error: problem };
  if (!UUID.test(slotId)) return { ok: false, error: "That time is no longer available. Pick another." };
  const hash = bookingHash(key);
  const freshCall = randomUUID();
  try {
    const { booked, info } = await withApplicant(null, async (tx) => {
      const [booked] = await tx<{ call_id: string; starts_at: Date; ends_at: Date; changed: boolean; booked_at: Date }[]>`
        select * from hub.book_slot(${requestId}, ${hash}, ${slotId}, ${freshCall}, ${inviteHash(inviteKey(freshCall))})`;
      const [info] = await tx<Info[]>`select * from hub.booking_info(${requestId}, ${hash})`;
      return { booked: booked!, info: info! };
    });
    const when = formatSlot(booked.starts_at, booked.ends_at, info.timezone);
    const zone = zoneName(info.timezone);
    const callUrl = inviteUrl(booked.call_id);
    const name = `${info.first_name} ${info.last_name}`;
    const team = await teamAddresses();
    const moment = booked.booked_at.getTime();
    await withApplicant(null, async (tx) => {
      await queueEmails(tx, [info.email], "booking.confirmed", bookingConfirmed({
        firstName: info.first_name, when, zone, callUrl, bookingUrl: bookingUrl(requestId), changed: booked.changed,
        calendarUrl: googleCalendarUrl({ title: "Sprout2STEM interview", start: booked.starts_at, end: booked.ends_at, details: `Join your interview: ${callUrl}` }),
      }), `booking_confirmed:${requestId}:${moment}`);
      await queueEmails(tx, team, "booking.team", bookingToTeam({
        what: booked.changed ? "changed" : "booked", name, reference: formatReference(info.reference), when, zone, adminUrl: adminRequestUrl(requestId),
      }), `booking_team:${requestId}:${moment}`);
    });
    sendQueuedSoon(await defaultChapterId());
    return { ok: true };
  } catch (e) {
    return { ok: false, error: refusal(e) };
  }
}

/** Cancels the applicant's time (up to 2 hours before) and tells the team. */
export async function cancelBookingAction(requestId: string, key: string): Promise<BookingResult> {
  const problem = await guard(requestId, key);
  if (problem) return { ok: false, error: problem };
  const hash = bookingHash(key);
  try {
    const info = await withApplicant(null, async (tx) => {
      const [info] = await tx<Info[]>`select * from hub.booking_info(${requestId}, ${hash})`;
      await tx`select hub.cancel_booking(${requestId}, ${hash})`;
      return info!;
    });
    if (info.starts_at && info.ends_at) {
      const team = await teamAddresses();
      await withApplicant(null, (tx) => queueEmails(tx, team, "booking.team", bookingToTeam({
        what: "cancelled", name: `${info.first_name} ${info.last_name}`, reference: formatReference(info.reference),
        when: formatSlot(info.starts_at!, info.ends_at!, info.timezone), zone: zoneName(info.timezone), adminUrl: adminRequestUrl(requestId),
      }), `booking_cancelled:${requestId}:${info.slot_id}:${Date.now()}`));
      sendQueuedSoon(await defaultChapterId());
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, error: refusal(e) };
  }
}
