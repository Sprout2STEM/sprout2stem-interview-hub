import "server-only";
import { isZone, type Place } from "./place";
import { phaseAt, sceneName, tempLabel, weatherOf, type Effect, type Phase } from "./rules";

/**
 * The weather and place search behind the hero's sky, from Open-Meteo (free, no key; credit shown
 * with the clock). Only the Hub's server calls it, with coordinates rounded to 0.1° (about 10 km),
 * so the service never learns who is asking. Weather is cached for 15 minutes. With SKY_FAKE=1
 * (the browser tests) made-up weather and places are used and nothing leaves the machine.
 */
export interface SkyState {
  place: Place;
  scene: string;
  effect: Effect;
  words: string;
  /** "41°F", or null when the weather couldn't be fetched. */
  temp: string | null;
  phase: Phase;
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const fake = () => process.env.SKY_FAKE === "1";

export async function getWeather(lat: number, lon: number): Promise<{ tempC: number; code: number } | null> {
  if (fake()) return fakeWeather(lat, lon);
  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${round1(lat)}&longitude=${round1(lon)}&current=temperature_2m,weather_code`;
    const res = await fetch(url, { signal: AbortSignal.timeout(2500), next: { revalidate: 900 } } as RequestInit);
    if (!res.ok) return null;
    const data = (await res.json()) as { current?: { temperature_2m?: unknown; weather_code?: unknown } };
    const tempC = Number(data.current?.temperature_2m);
    const code = Number(data.current?.weather_code);
    return Number.isFinite(tempC) && Number.isFinite(code) ? { tempC, code } : null;
  } catch {
    return null;
  }
}

/** Cities, states and countries matching what was typed (two letters at least). */
export async function searchPlaces(query: string): Promise<Place[]> {
  const q = query.trim().slice(0, 80);
  if (q.length < 2) return [];
  if (fake()) return FAKE_PLACES.filter((p) => p.name.toLowerCase().startsWith(q.toLowerCase())).map((p) => ({ ...p }));
  try {
    const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=6&language=en&format=json`;
    const res = await fetch(url, { signal: AbortSignal.timeout(2500), next: { revalidate: 86_400 } } as RequestInit);
    if (!res.ok) return [];
    const data = (await res.json()) as { results?: { name?: string; admin1?: string; country_code?: string; latitude?: number; longitude?: number; timezone?: string }[] };
    return (data.results ?? [])
      .filter((r) => r.name && Number.isFinite(r.latitude) && Number.isFinite(r.longitude) && r.timezone && isZone(r.timezone))
      .map((r) => ({ name: r.name!.slice(0, 80), region: (r.admin1 ?? "").slice(0, 80), country: (r.country_code ?? "").toUpperCase().slice(0, 2),
        lat: r.latitude!, lon: r.longitude!, tz: r.timezone!, detected: false }));
  } catch {
    return [];
  }
}

/** A place for a time zone alone (when the visitor's location isn't known): its main city. */
export async function placeForZone(tz: string): Promise<Place | null> {
  if (!isZone(tz)) return null;
  const city = tz.split("/").pop()?.replaceAll("_", " ") ?? "";
  const found = await searchPlaces(city);
  return found.find((p) => p.tz === tz) ?? null;
}

export async function skyFor(place: Place, now: Date): Promise<SkyState> {
  const weather = await getWeather(place.lat, place.lon);
  const w = weatherOf(weather ? weather.code : null);
  const phase = (fake() ? FAKE_PHASE[place.name] : undefined) ?? phaseAt(now, place.lat, place.lon);
  return { place, scene: sceneName(phase, w.sky), effect: w.effect, words: w.words, temp: weather ? tempLabel(weather.tempC, place.country) : null, phase };
}

// ───────────── Test mode ─────────────
const FAKE_PLACES: Place[] = [
  { name: "Tokyo", region: "Tokyo", country: "JP", lat: 35.69, lon: 139.69, tz: "Asia/Tokyo", detected: false },
  { name: "Seattle", region: "Washington", country: "US", lat: 47.61, lon: -122.33, tz: "America/Los_Angeles", detected: false },
  { name: "Oslo", region: "Oslo", country: "NO", lat: 59.91, lon: 10.75, tz: "Europe/Oslo", detected: false },
  { name: "London", region: "England", country: "GB", lat: 51.51, lon: -0.13, tz: "Europe/London", detected: false },
  { name: "Chicago", region: "Illinois", country: "US", lat: 41.88, lon: -87.63, tz: "America/Chicago", detected: false },
  // Made-up places with a fixed time of day, so the hero's life can be tested at any hour.
  { name: "Dawnton", region: "", country: "", lat: 10, lon: -30, tz: "UTC", detected: false },
  { name: "Noonburg", region: "", country: "", lat: 12, lon: -33, tz: "UTC", detected: false },
  { name: "Nightford", region: "", country: "", lat: 14, lon: -36, tz: "UTC", detected: false },
  { name: "Stormhaven", region: "", country: "", lat: 16, lon: -39, tz: "UTC", detected: false },
];
const FAKE_PHASE: Record<string, Phase> = { Dawnton: "dawn", Noonburg: "day", Nightford: "night", Stormhaven: "day" };
const FAKE_WEATHER: { lat: number; lon: number; tempC: number; code: number }[] = [
  { lat: 35.69, lon: 139.69, tempC: 9, code: 0 },      // Tokyo: clear
  { lat: 47.61, lon: -122.33, tempC: 8, code: 63 },    // Seattle: rain
  { lat: 59.91, lon: 10.75, tempC: -3, code: 73 },     // Oslo: snow
  { lat: 40.38, lon: -74.53, tempC: 6, code: 61 },     // South Brunswick: light rain
  { lat: 10, lon: -30, tempC: 14, code: 0 },           // Dawnton: clear
  { lat: 12, lon: -33, tempC: 22, code: 0 },           // Noonburg: clear
  { lat: 14, lon: -36, tempC: 16, code: 0 },           // Nightford: clear
  { lat: 16, lon: -39, tempC: 18, code: 95 },          // Stormhaven: thunderstorm
];
function fakeWeather(lat: number, lon: number) {
  const near = FAKE_WEATHER.find((w) => Math.abs(w.lat - lat) < 1 && Math.abs(w.lon - lon) < 1);
  return near ? { tempC: near.tempC, code: near.code } : { tempC: 12, code: 2 };
}
