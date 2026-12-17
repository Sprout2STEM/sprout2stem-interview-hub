/**
 * The call's layout rule. In the grid everyone is the same size; otherwise one person fills the stage
 * and the rest sit in a strip beside it: whoever is pinned, else a shared screen, else (in speaker
 * view) whoever spoke last. "self" is your own tile.
 */
export type View = "grid" | "speaker";

export interface StageInput {
  /** Every tile, your own ("self") first. */
  ids: string[];
  pinned: string | null;
  view: View;
  lastSpeaker: string | null;
  /** Someone else presenting their screen. */
  presenting: string | null;
}

export function stage({ ids, pinned, view, lastSpeaker, presenting }: StageInput): { main: string; strip: string[] } | null {
  if (ids.length < 2) return null;
  const has = (id: string | null): id is string => !!id && ids.includes(id);
  const others = ids.filter((id) => id !== "self");
  let main: string | null = null;
  if (has(pinned)) main = pinned;
  else if (has(presenting)) main = presenting;
  else if (view === "speaker") main = has(lastSpeaker) && lastSpeaker !== "self" ? lastSpeaker : others[0] ?? null;
  if (!main) return null;
  return { main, strip: ids.filter((id) => id !== main) };
}

/** Raised hands first, in the order they went up; then everyone else as they were. */
export function handOrder<T extends { hand: number | null }>(people: T[]): T[] {
  const up = people.filter((p) => p.hand !== null).sort((a, b) => a.hand! - b.hand!);
  return [...up, ...people.filter((p) => p.hand === null)];
}
