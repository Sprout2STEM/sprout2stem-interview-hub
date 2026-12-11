/** Columns for the video grid, like Google Meet: one big tile, side by side for two, two by two up to four. */
export function gridColumns(count: number, wide: boolean): number {
  if (count <= 1) return 1;
  if (count === 2) return wide ? 2 : 1;
  return 2;
}

/** The letter shown in the circle when someone's camera is off. */
export function initials(name: string): string {
  return name.trim().charAt(0).toUpperCase() || "?";
}
