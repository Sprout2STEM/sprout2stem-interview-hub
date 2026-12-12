// How interview times read in pages and emails. Times are exact moments; they're shown in the
// chapter's time zone (and, on the booking page, also in the applicant's own).

const plain = (s: string) => s.replace(/[  ]/g, " ");

/** "4:00 PM" */
export function formatSlotTime(at: Date, tz: string): string {
  return plain(new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(at));
}

/** "Tuesday, December 15, 2026" */
export function formatSlotDay(at: Date, tz: string): string {
  return plain(new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "long", month: "long", day: "numeric", year: "numeric" }).format(at));
}

/** "Tuesday, December 15, 4:00 PM": no year, for the request list. */
export function formatSlotShort(at: Date, tz: string): string {
  return `${plain(new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "long", month: "long", day: "numeric" }).format(at))}, ${formatSlotTime(at, tz)}`;
}

/** "4:00–4:30 PM", or "11:30 AM–12:30 PM" across noon. */
export function formatSlotRange(start: Date, end: Date, tz: string): string {
  const from = formatSlotTime(start, tz);
  const to = formatSlotTime(end, tz);
  const sameHalf = from.slice(-2) === to.slice(-2);
  return `${sameHalf ? from.slice(0, -3) : from}–${to}`;
}

/** "Tuesday, December 15, 2026, 4:00–4:30 PM" */
export function formatSlot(start: Date, end: Date, tz: string): string {
  return `${formatSlotDay(start, tz)}, ${formatSlotRange(start, end, tz)}`;
}

/** The calendar day in that time zone, for grouping: "2026-12-15". */
export function dayKey(at: Date, tz: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}

/** "New York time" from "America/New_York". */
export function zoneName(tz: string): string {
  return `${(tz.split("/").pop() ?? tz).replaceAll("_", " ")} time`;
}

const utcStamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

/** An "Add to Google Calendar" link (no account or attachment needed). */
export function googleCalendarUrl(e: { title: string; start: Date; end: Date; details: string }): string {
  const url = new URL("https://calendar.google.com/calendar/render");
  url.searchParams.set("action", "TEMPLATE");
  url.searchParams.set("text", e.title);
  url.searchParams.set("dates", `${utcStamp(e.start)}/${utcStamp(e.end)}`);
  url.searchParams.set("details", e.details);
  return url.toString();
}
