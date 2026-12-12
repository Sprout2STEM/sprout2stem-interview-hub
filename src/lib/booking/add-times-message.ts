// The message under "Add times": what was added, and plainly why any times were skipped.
import { formatSlotRange } from "./time";

export interface AddTimesOutcome {
  added: number;
  /** Times in the block that had already started. */
  past: number;
  /** Times in the block that ran into ones already added. */
  overlapped: number;
  /** The existing times they ran into, earliest first. */
  clashes: { starts_at: Date; ends_at: Date }[];
  /** "Wednesday, January 20, 2027" */
  day: string;
  tz: string;
}

const SHOWN = 4;

/** "A", "A and B", "A, B and C", "A, B, C, D and 2 more" */
function list(items: string[]): string {
  const shown = items.slice(0, SHOWN);
  const more = items.length - shown.length;
  if (more > 0) return `${shown.join(", ")} and ${more} more`;
  return shown.length <= 1 ? (shown[0] ?? "") : `${shown.slice(0, -1).join(", ")} and ${shown.at(-1)}`;
}

export function addTimesMessage(o: AddTimesOutcome): { error: string | null; done?: string } {
  const clashes = list(o.clashes.map((c) => formatSlotRange(c.starts_at, c.ends_at, o.tz)));
  const skippedPast = o.past ? `${o.past} that ${o.past === 1 ? "has" : "have"} already passed` : "";
  const skippedOverlap = o.overlapped
    ? `${o.overlapped} that ${o.overlapped === 1 ? "overlaps" : "overlap"} ${clashes || "times"}, which you'd already added`
    : "";
  const skipped = [skippedPast, skippedOverlap].filter(Boolean).join(" and ");

  if (o.added > 0) {
    return { error: null, done: `Added ${o.added} time${o.added === 1 ? "" : "s"} on ${o.day}.${skipped ? ` Skipped ${skipped}.` : ""}` };
  }
  if (o.overlapped && !o.past) {
    const one = o.overlapped === 1;
    const theirs = o.clashes.length === 1;
    return {
      error: `${one ? "That time overlaps" : "Those times overlap"} ${theirs ? "an interview time" : "interview times"} you've already added`
        + `${clashes ? `: ${clashes} on ${o.day}` : ""}. Choose ${one ? "a time" : "times"} that ${one ? "doesn't" : "don't"} overlap, `
        + `or remove the existing ${theirs ? "one" : "ones"} first.`,
    };
  }
  if (o.past && !o.overlapped) {
    return { error: o.past === 1 ? "That time has already passed. Choose a later time." : "Those times have already passed. Choose a later day or time." };
  }
  if (skipped) return { error: `No times added. Skipped ${skipped}.` };
  return { error: "No times added. The time range is shorter than one interview." };
}
