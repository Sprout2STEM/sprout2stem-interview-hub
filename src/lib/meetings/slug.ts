/**
 * A Sprout2STEM meeting's link (/m/<slug>): the meeting's name, readable, plus five random characters
 * so links can't be guessed from a name ("Robotics weekly" → robotics-weekly-k7f3q). The database
 * accepts ^[a-z0-9-]{3,60}$.
 */
const READABLE = "abcdefghijkmnpqrstuvwxyz23456789"; // no 0/o, 1/l

export function randomSuffix(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(5));
  return [...bytes].map((b) => READABLE[b % READABLE.length]).join("");
}

export function meetingSlug(name: string, suffix: string): string {
  const words = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
  let base = "";
  for (const w of words) {
    const next = base ? `${base}-${w}` : w;
    if (next.length > 40) break;
    base = next;
  }
  if (!base) base = words[0]?.slice(0, 40) ?? "";
  return `${base || "meeting"}-${suffix}`;
}

export function isMeetingSlug(s: string): boolean {
  return /^[a-z0-9-]{3,60}$/.test(s);
}
