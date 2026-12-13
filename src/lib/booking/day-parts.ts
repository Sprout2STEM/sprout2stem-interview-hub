import { dayKey } from "./time";

/**
 * The booking page's grouping: free times by day, then by part of the day, all in the chapter's time
 * zone. Morning is before noon, Afternoon noon to 4:59 PM, Evening from 5 PM.
 */
export type Part = "morning" | "afternoon" | "evening";
const ORDER: Part[] = ["morning", "afternoon", "evening"];

export function partOfDay(at: Date, tz: string): Part {
  const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", hourCycle: "h23" }).format(at));
  return hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening";
}

export function groupByDay<T extends { start: string }>(slots: T[], tz: string): { key: string; slots: T[]; parts: { part: Part; slots: T[] }[] }[] {
  const days = new Map<string, T[]>();
  for (const s of slots) {
    const key = dayKey(new Date(s.start), tz);
    days.set(key, [...(days.get(key) ?? []), s]);
  }
  return [...days].map(([key, list]) => ({
    key,
    slots: list,
    parts: ORDER.map((part) => ({ part, slots: list.filter((s) => partOfDay(new Date(s.start), tz) === part) })).filter((p) => p.slots.length > 0),
  }));
}
