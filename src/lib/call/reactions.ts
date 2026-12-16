/**
 * Call reactions (physics part 4, #37): a few on-theme emoji anyone in a call can send; everyone sees
 * them float up from the bottom of the call. They travel with the call's camera/microphone status
 * message ("media", one optional field the server checks against this list), so no database change.
 */
export const REACTIONS = { clover: "🍀", sprout: "🌱", clap: "👏", thumbs: "👍", heart: "❤️" } as const;
export type Reaction = keyof typeof REACTIONS;
export const REACTION_NAMES: Record<Reaction, string> = { clover: "Clover", sprout: "Sprout", clap: "Clap", thumbs: "Thumbs up", heart: "Heart" };
export const isReaction = (v: unknown): v is Reaction => typeof v === "string" && Object.hasOwn(REACTIONS, v);
/** At most one reaction this often (ms) from one person. */
export const REACTION_GAP_MS = 700;
