/**
 * Whether the Hub moves. It doesn't for anyone whose device asks for reduced motion. Anyone else can pause
 * it with the button in the sky, and the choice stays in their own browser. A computer too slow to show
 * it smoothly gets the still page for the rest of the visit (`rest`), unless the person chose to have it on.
 */
const KEY = "hub-motion"; // "on", "off" or nothing: their own choice
const RESTING = "hub-motion-rest"; // too slow, this visit
const CHANGED = "sea:motion";

const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)");
const get = (where: () => Storage, key: string) => {
  try {
    return where().getItem(key);
  } catch {
    return null; // storage unavailable
  }
};
const set = (where: () => Storage, key: string, value: string | null) => {
  try {
    if (value === null) where().removeItem(key);
    else where().setItem(key, value);
  } catch {
    /* storage unavailable: it lasts until the page is closed */
  }
};
const mine = () => localStorage, visit = () => sessionStorage;

export function paused(): boolean {
  const choice = get(mine, KEY);
  return choice === "off" || (choice !== "on" && get(visit, RESTING) !== null);
}
export const deviceIsStill = () => reduced().matches;
export const motionOn = () => !reduced().matches && !paused();
/** They pressed the button to have it on: then it stays on, however slow the computer. */
export const chosenOn = () => get(mine, KEY) === "on";

const tell = () => window.dispatchEvent(new CustomEvent(CHANGED));
export function setPaused(off: boolean) {
  set(mine, KEY, off ? "off" : "on");
  set(visit, RESTING, null);
  tell();
}
/** This computer can't show it smoothly: hold still. */
export function rest() {
  set(visit, RESTING, "1");
  tell();
}

export function onMotionChange(f: () => void): () => void {
  const media = reduced();
  media.addEventListener("change", f);
  window.addEventListener(CHANGED, f);
  window.addEventListener("storage", f);
  return () => {
    media.removeEventListener("change", f);
    window.removeEventListener(CHANGED, f);
    window.removeEventListener("storage", f);
  };
}
