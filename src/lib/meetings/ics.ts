/**
 * A Sprout2STEM meeting as a calendar file (.ics, RFC 5545), for "Add to calendar": works in Google
 * Calendar, Outlook and Apple Calendar. One event: an hour from the meeting's time, the link as its
 * place; without a time, an all-day reminder.
 */
const CRLF = "\r\n";
const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const day = (d: Date) => d.toISOString().slice(0, 10).replace(/-/g, "");
const text = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

/** Lines longer than 75 bytes continue on the next line after a space (never splitting a character). */
function fold(line: string): string {
  const enc = new TextEncoder();
  const out: string[] = [];
  let cur = "";
  for (const ch of line) {
    const limit = out.length === 0 ? 75 : 74; // continuation lines start with a space
    if (enc.encode(cur + ch).length > limit) {
      out.push(cur);
      cur = "";
    }
    cur += ch;
  }
  out.push(cur);
  return out.join(`${CRLF} `);
}

export function meetingIcs(m: { uid: string; title: string; url: string; agenda: string | null; startsAt: Date | null; now: Date }): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Sprout2STEM//Interview Hub//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${m.uid}@sprout2stem`,
    `DTSTAMP:${stamp(m.now)}`,
    ...(m.startsAt
      ? [`DTSTART:${stamp(m.startsAt)}`, `DTEND:${stamp(new Date(m.startsAt.getTime() + 60 * 60 * 1000))}`]
      : [`DTSTART;VALUE=DATE:${day(m.now)}`]),
    `SUMMARY:${text(m.title)}`,
    `LOCATION:${text(m.url)}`,
    `URL:${m.url}`,
    `DESCRIPTION:${text([m.agenda, `Join: ${m.url}`].filter(Boolean).join("\n\n"))}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.map(fold).join(CRLF) + CRLF;
}
