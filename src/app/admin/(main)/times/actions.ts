"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/admin/auth";
import { bookingHash, bookingKey, bookingUrl } from "@/lib/booking/keys";
import { queueEmails } from "@/lib/booking/notify";
import { formatSlotDay, formatSlotTime, zoneName } from "@/lib/booking/time";
import { defaultChapterId, withApplicant } from "@/lib/db/context";
import { sendQueuedSoon } from "@/lib/email/notify-team";
import { bookingCancelledByTeam, bookingLink } from "@/lib/email/templates";
import { formatReference } from "@/lib/open-requests/reference";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export interface AddTimesState {
  error: string | null;
  done?: string;
}

/** "Add times": a block on one day, split into slots of the chosen length. */
export async function addTimesAction(_prev: AddTimesState, fd: FormData): Promise<AddTimesState> {
  const session = await requireAdmin();
  const date = String(fd.get("date") ?? "");
  const from = String(fd.get("from") ?? "");
  const to = String(fd.get("to") ?? "");
  const minutes = Number(fd.get("minutes") ?? 30);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { error: "Choose a day." };
  if (!/^\d{2}:\d{2}$/.test(from) || !/^\d{2}:\d{2}$/.test(to)) return { error: "Choose a start and an end time." };
  try {
    const [row] = await withApplicant(null, (tx) => tx<{ added: number; skipped: number }[]>`
      select * from hub.admin_add_slots(${session}, ${date}::date, ${from}::time, ${to}::time, ${minutes})`);
    const added = row?.added ?? 0;
    const skipped = row?.skipped ?? 0;
    const times = (n: number) => `${n} time${n === 1 ? "" : "s"}`;
    if (added > 0) revalidatePath("/admin/times");
    if (added === 0) return { error: `No times added: ${skipped ? `all ${times(skipped)} overlapped others or were in the past.` : "the block is shorter than one interview."}` };
    return { error: null, done: `Added ${times(added)}.${skipped ? ` Skipped ${times(skipped)} that overlapped others or were in the past.` : ""}` };
  } catch (e) {
    const m = (e as Error).message ?? "";
    const reason = m.match(/^validation: (.+)$/)?.[1];
    return { error: reason ? reason.charAt(0).toUpperCase() + reason.slice(1) + "." : "Something went wrong. Please try again." };
  }
}

export async function removeTimeAction(fd: FormData): Promise<void> {
  const session = await requireAdmin();
  const slot = String(fd.get("slot") ?? "");
  if (UUID.test(slot)) {
    await withApplicant(null, (tx) => tx`select hub.admin_remove_slot(${session}, ${slot})`).catch(() => {});
  }
  redirect("/admin/times");
}

/** Frees a booked time and asks the applicant to pick another. */
export async function cancelBookingAsTeamAction(fd: FormData): Promise<void> {
  const session = await requireAdmin();
  const slot = String(fd.get("slot") ?? "");
  const back = String(fd.get("back") ?? "/admin/times");
  if (UUID.test(slot)) {
    const [row] = await withApplicant(null, async (tx) => {
      const rows = await tx<{ request_id: string; email: string; first_name: string; starts_at: Date }[]>`select * from hub.admin_cancel_booking(${session}, ${slot})`;
      const [tz] = await tx<{ timezone: string }[]>`select timezone from hub.chapters where id = hub.chapter()`;
      return rows.map((r) => ({ ...r, timezone: tz!.timezone }));
    });
    if (row) {
      await withApplicant(null, (tx) => queueEmails(tx, [row.email], "booking.cancelled_by_team", bookingCancelledByTeam({
        firstName: row.first_name, when: `${formatSlotDay(row.starts_at, row.timezone)}, ${formatSlotTime(row.starts_at, row.timezone)}`,
        zone: zoneName(row.timezone), bookingUrl: bookingUrl(row.request_id),
      }), `booking_team_cancel:${slot}:${Date.now()}`));
      sendQueuedSoon(await defaultChapterId());
    }
  }
  redirect(back.startsWith("/admin") ? back : "/admin/times");
}

/** "Send booking link" on a request (for requests from before booking, or to send it again). */
export async function sendBookingLinkAction(fd: FormData): Promise<void> {
  const session = await requireAdmin();
  const request = String(fd.get("request") ?? "");
  if (!UUID.test(request)) redirect("/admin");
  const [row] = await withApplicant(null, (tx) => tx<{ email: string; first_name: string; reference: string }[]>`
    select * from hub.admin_set_booking_hash(${session}, ${request}, ${bookingHash(bookingKey(request))})`);
  if (row) {
    await withApplicant(null, (tx) => queueEmails(tx, [row.email], "booking.link", bookingLink({
      firstName: row.first_name, reference: formatReference(row.reference), url: bookingUrl(request),
    }), `booking_link_team:${request}:${Math.floor(Date.now() / 60_000)}`));
    sendQueuedSoon(await defaultChapterId());
  }
  redirect(`/admin/requests/${request}?sent=booking`);
}
