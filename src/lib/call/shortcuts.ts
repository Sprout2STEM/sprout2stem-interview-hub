/**
 * The call's keyboard shortcuts, as in other video calls: Ctrl (⌘ on a Mac) + D turns the microphone
 * on or off, + E the camera, + Alt + H raises or lowers your hand.
 */
export type Shortcut = "mic" | "camera" | "hand";

export const SHORTCUTS: { keys: string; what: string }[] = [
  { keys: "Ctrl/⌘ + D", what: "Microphone on or off" },
  { keys: "Ctrl/⌘ + E", what: "Camera on or off" },
  { keys: "Ctrl/⌘ + Alt + H", what: "Raise or lower your hand" },
];

export function shortcutFor(e: { key: string; code?: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean }): Shortcut | null {
  if (!(e.ctrlKey || e.metaKey) || e.shiftKey) return null;
  const k = e.key.toLowerCase();
  if (e.altKey) return k === "h" || e.code === "KeyH" ? "hand" : null;
  if (k === "d") return "mic";
  if (k === "e") return "camera";
  return null;
}
