/**
 * The parts of a place the browser needs (the hero's chip): its shape, the cookie name and the
 * label. Kept apart from place.ts so the browser never loads zod: zod tries `new Function` once to
 * see whether it may, and the strict Content Security Policy reports that as a violation.
 */
export interface Place {
  name: string;
  region: string;
  /** Two-letter country code ("US"), or "" if unknown. */
  country: string;
  lat: number;
  lon: number;
  /** An IANA time zone, e.g. "America/New_York". */
  tz: string;
  /** True when found from the visitor's connection, false when chosen or the fallback. */
  detected: boolean;
}

export const PLACE_COOKIE = "hub_place";

/** "Tokyo, Japan"-style label for the chip: city, then state or country. */
export function placeLabel(p: Place): string {
  const where = p.region && p.region !== p.name ? p.region : p.country ? countryName(p.country) : "";
  return where ? `${p.name}, ${where}` : p.name;
}

function countryName(code: string): string {
  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}
