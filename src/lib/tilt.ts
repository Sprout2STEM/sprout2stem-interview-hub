/**
 * Tilting the phone (brainstorm #43): the phone's orientation as two numbers from -1 to 1 (left/right
 * and toward/away, relative to how it was held when it started), shared with the hero's parallax and
 * rain. Android sends orientation without asking; an iPhone needs a tap that asks permission first
 * (`needsPermission`), so the hero shows a small "Tilt" button there. Browser only.
 */
export interface Tilt { x: number; y: number }

/** Maps orientation angles (degrees) to -1…1, ±30° being full tilt; swapped when the screen is turned. */
export function tiltFrom(gamma: number, beta: number, baseBeta: number, screenAngle = 0): Tilt {
  const clamp = (v: number) => Math.max(-1, Math.min(1, v / 30));
  const lr = gamma;
  const fb = beta - baseBeta;
  const a = ((screenAngle % 360) + 360) % 360;
  if (a === 90) return { x: clamp(fb), y: clamp(-lr) };
  if (a === 270) return { x: clamp(-fb), y: clamp(lr) };
  if (a === 180) return { x: clamp(-lr), y: clamp(-fb) };
  return { x: clamp(lr), y: clamp(fb) };
}

type Listener = (t: Tilt) => void;
const listeners = new Set<Listener>();
const offerListeners = new Set<() => void>();
let current: Tilt = { x: 0, y: 0 };
let started = false;
let base: number | null = null;

export const getTilt = () => current;
export function subscribeTilt(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

type WithPermission = { requestPermission?: () => Promise<"granted" | "denied"> };
export function needsPermission(): boolean {
  return typeof window !== "undefined" && typeof (window.DeviceOrientationEvent as unknown as WithPermission | undefined)?.requestPermission === "function";
}

function onOrientation(e: DeviceOrientationEvent) {
  if (e.gamma === null || e.beta === null) return;
  base ??= e.beta;
  // Upright or sideways from the page's own shape (the screen's reported angle can disagree, e.g. in
  // emulators); which way round from the screen's angle.
  const raw = screen.orientation?.angle ?? 0;
  const angle = window.innerWidth > window.innerHeight ? (raw === 270 ? 270 : 90) : raw === 180 ? 180 : 0;
  current = tiltFrom(e.gamma, e.beta, base, angle);
  document.documentElement.dataset.tiltX = current.x.toFixed(2); // for the browser tests
  for (const fn of listeners) fn(current);
}

function attach() {
  if (started) return;
  window.addEventListener("deviceorientation", onOrientation);
  started = true;
  document.documentElement.dataset.tilt = "on"; // for the browser tests
  for (const fn of offerListeners) fn();
}

/** Starts listening (asking first where the phone requires it); resolves whether tilt is on. */
export async function startTilt(): Promise<boolean> {
  if (started) return true;
  if (typeof window === "undefined" || !("DeviceOrientationEvent" in window)) return false;
  if (needsPermission()) {
    try {
      const answer = await (window.DeviceOrientationEvent as unknown as Required<WithPermission>).requestPermission();
      if (answer !== "granted") return false;
    } catch {
      return false;
    }
  }
  attach();
  return true;
}

// ───────────── The "Tilt" offer (iPhone: Apple requires a tap to allow motion) ─────────────
const KEY = "hub_tilt";
const stored = (): string | null => {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
};
export function subscribeOffer(fn: () => void): () => void {
  offerListeners.add(fn);
  return () => offerListeners.delete(fn);
}
/** Whether to show the "Tilt" button: a touch phone that needs permission, not yet answered or running. */
export function tiltOffered(): boolean {
  if (typeof window === "undefined" || started || !needsPermission()) return false;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || !window.matchMedia("(pointer: coarse)").matches) return false;
  return stored() === null;
}
/** Asks (from a tap), remembers the answer on this device, and hides the offer. */
export async function acceptTilt(): Promise<boolean> {
  const ok = await startTilt();
  try {
    localStorage.setItem(KEY, ok ? "on" : "off");
  } catch {
    // private mode: just don't remember
  }
  for (const fn of offerListeners) fn();
  return ok;
}
/**
 * Starts tilt where no question is needed (Android phones), or, where it was allowed before on this
 * device (iPhone), at the first tap on the page (Apple still needs a tap each visit).
 */
export function autoTilt(): () => void {
  if (typeof window === "undefined" || window.matchMedia("(prefers-reduced-motion: reduce)").matches || !window.matchMedia("(pointer: coarse)").matches) return () => {};
  if (!needsPermission()) {
    void startTilt();
    return () => {};
  }
  // Some browsers have the question but grant without asking (Chrome on Android): try quietly first.
  // Where a tap is really needed (iPhone) this is refused, and the "Tilt" button stays.
  void (window.DeviceOrientationEvent as unknown as Required<WithPermission>).requestPermission().then(
    (answer) => { if (answer === "granted") attach(); },
    () => {},
  );
  if (stored() !== "on") return () => {};
  const once = () => void startTilt();
  window.addEventListener("pointerdown", once, { once: true });
  return () => window.removeEventListener("pointerdown", once);
}
