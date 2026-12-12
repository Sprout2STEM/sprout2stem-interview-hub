// Which season the home panel dresses for, by month in the chapter's time zone.
export type Season = "winter" | "spring" | "summer" | "autumn";

export function season(at: Date, tz: string): Season {
  const month = Number(new Intl.DateTimeFormat("en-US", { timeZone: tz, month: "numeric" }).format(at));
  if (month === 12 || month <= 2) return "winter";
  if (month <= 5) return "spring";
  if (month <= 8) return "summer";
  return "autumn";
}
