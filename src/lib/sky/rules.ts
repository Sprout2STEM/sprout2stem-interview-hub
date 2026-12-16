/**
 * The hero's sky (components/cinema/hero-sky.tsx): which Blender render and which live effect to
 * show for a place, its weather and the time there. Pure numbers and words, no I/O.
 *
 * Sun times use the standard sunrise equation (accurate to a couple of minutes), so the scene
 * follows the time of day even when the weather service can't be reached.
 */
export type Phase = "dawn" | "day" | "golden" | "dusk" | "night";
export type Sky = "clear" | "overcast" | "snow";
export type Effect = "none" | "fog" | "drizzle" | "rain" | "snow" | "storm";

const DAY_MS = 86_400_000;
const rad = Math.PI / 180;
const julian = (ms: number) => ms / DAY_MS + 2440587.5;
const fromJulian = (j: number) => new Date((j - 2440587.5) * DAY_MS);

/** Sunrise and sunset for the place's day around `when`, or which way a polar day goes. */
export function sunTimes(when: Date, lat: number, lon: number): { sunrise: Date; sunset: Date } | { polar: "day" | "night" } {
  // The solar noon nearest `when` at this longitude picks the day.
  const n = Math.round(julian(when.getTime()) + lon / 360 - 2451545.0);
  const jStar = n - lon / 360;
  const M = (357.5291 + 0.98560028 * jStar) % 360;
  const C = 1.9148 * Math.sin(M * rad) + 0.02 * Math.sin(2 * M * rad) + 0.0003 * Math.sin(3 * M * rad);
  const lambda = (M + C + 180 + 102.9372) % 360;
  const transit = 2451545.0 + jStar + 0.0053 * Math.sin(M * rad) - 0.0069 * Math.sin(2 * lambda * rad);
  const sinDecl = Math.sin(lambda * rad) * Math.sin(23.4397 * rad);
  const cosDecl = Math.cos(Math.asin(sinDecl));
  const cosW = (Math.sin(-0.833 * rad) - Math.sin(lat * rad) * sinDecl) / (Math.cos(lat * rad) * cosDecl);
  if (cosW > 1) return { polar: "night" };
  if (cosW < -1) return { polar: "day" };
  const w = Math.acos(cosW) / rad;
  return { sunrise: fromJulian(transit - w / 360), sunset: fromJulian(transit + w / 360) };
}

/** Dawn is sunrise ± 45 min; golden hour the 75 min before sunset; dusk the 45 min after. */
export function phaseAt(now: Date, lat: number, lon: number): Phase {
  const t = sunTimes(now, lat, lon);
  if ("polar" in t) return t.polar === "day" ? "day" : "night";
  const m = (d: Date) => (now.getTime() - d.getTime()) / 60_000;
  const fromRise = m(t.sunrise);
  const fromSet = m(t.sunset);
  if (Math.abs(fromRise) <= 45) return "dawn";
  if (fromSet >= -75 && fromSet < 0) return "golden";
  if (fromSet >= 0 && fromSet < 45) return "dusk";
  if (fromRise > 45 && fromSet < -75) return "day";
  return "night";
}

/** WMO weather codes (as Open-Meteo reports them) to a sky, a live effect and a few words. */
export function weatherOf(code: number | null): { sky: Sky; effect: Effect; words: string } {
  if (code === null) return { sky: "clear", effect: "none", words: "" };
  const w = (sky: Sky, effect: Effect, words: string) => ({ sky, effect, words });
  if (code === 0) return w("clear", "none", "Clear");
  if (code === 1) return w("clear", "none", "Mainly clear");
  if (code === 2) return w("clear", "none", "Partly cloudy");
  if (code === 3) return w("overcast", "none", "Overcast");
  if (code === 45 || code === 48) return w("overcast", "fog", "Fog");
  if (code >= 51 && code <= 55) return w("overcast", "drizzle", "Drizzle");
  if (code === 56 || code === 57) return w("overcast", "drizzle", "Freezing drizzle");
  if (code === 61) return w("overcast", "rain", "Light rain");
  if (code === 63) return w("overcast", "rain", "Rain");
  if (code === 65) return w("overcast", "rain", "Heavy rain");
  if (code === 66 || code === 67) return w("overcast", "rain", "Freezing rain");
  if (code === 71) return w("snow", "snow", "Light snow");
  if (code === 73) return w("snow", "snow", "Snow");
  if (code === 75) return w("snow", "snow", "Heavy snow");
  if (code === 77) return w("snow", "snow", "Snow grains");
  if (code >= 80 && code <= 82) return w("overcast", "rain", "Rain showers");
  if (code === 85 || code === 86) return w("snow", "snow", "Snow showers");
  if (code === 95) return w("overcast", "storm", "Thunderstorm");
  if (code === 96 || code === 99) return w("overcast", "storm", "Thunderstorm with hail");
  return w("clear", "none", "");
}

/** The render's name in public/art (art/blender/clover.py renders each one). */
export function sceneName(phase: Phase, sky: Sky): string {
  if (sky === "snow") return phase === "dusk" || phase === "night" ? "sky-night-snow" : "sky-day-snow";
  return `sky-${phase}-${sky}`;
}

/** °F in the United States (and its territories), °C everywhere else. */
const FAHRENHEIT = new Set(["US", "PR", "GU", "VI", "AS", "MP", "UM"]);
export function tempLabel(celsius: number, country: string): string {
  return FAHRENHEIT.has(country.toUpperCase()) ? `${Math.round(celsius * 9 / 5 + 32)}°F` : `${Math.round(celsius)}°C`;
}
