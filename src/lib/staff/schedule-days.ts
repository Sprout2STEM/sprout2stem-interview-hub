/** Every date from first to last (YYYY-MM-DD, inclusive), or null if the range is backwards or longer than `max` days. */
export function daysBetween(first: string, last: string, max = 31): string[] | null {
  const parse = (s: string) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
  const start = parse(first);
  const end = parse(last);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return null;
  const days: string[] = [];
  for (let t = start; t <= end; t += 86_400_000) {
    days.push(new Date(t).toISOString().slice(0, 10));
    if (days.length > max) return null;
  }
  return days;
}
