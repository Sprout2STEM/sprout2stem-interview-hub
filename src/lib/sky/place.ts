import { z } from "zod";

/**
 * Where the hero's sky and clock are for: a place the visitor chose (remembered in the `hub_place`
 * cookie), else where they are (approximate, city level, from the host's own location headers;
 * nothing is stored), else the chapter's town. Usable on the server and in the browser.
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

export function isZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz.length > 0 && tz.length <= 64;
  } catch {
    return false;
  }
}

export const placeShape = z.object({
  name: z.string().trim().min(1).max(80),
  region: z.string().trim().max(80),
  country: z.string().trim().regex(/^([A-Za-z]{2})?$/),
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
  tz: z.string().refine(isZone),
});

/** A place chosen in the picker, from its cookie. Anything odd is ignored. */
export function parsePlaceCookie(raw: string | undefined): Place | null {
  if (!raw) return null;
  try {
    const p = placeShape.safeParse(JSON.parse(decodeURIComponent(raw)));
    return p.success ? { ...p.data, country: p.data.country.toUpperCase(), detected: false } : null;
  } catch {
    return null;
  }
}

/** Where the visitor is, from the host's location headers (Vercel's `x-vercel-ip-*`). */
export function placeFromHeaders(h: { get(name: string): string | null }): Place | null {
  const lat = Number(h.get("x-vercel-ip-latitude"));
  const lon = Number(h.get("x-vercel-ip-longitude"));
  if (!h.get("x-vercel-ip-latitude") || !h.get("x-vercel-ip-longitude") || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const decode = (v: string | null) => {
    try {
      return v ? decodeURIComponent(v) : "";
    } catch {
      return v ?? "";
    }
  };
  const tz = decode(h.get("x-vercel-ip-timezone"));
  const p = placeShape.safeParse({
    name: decode(h.get("x-vercel-ip-city")) || "Your area",
    region: decode(h.get("x-vercel-ip-country-region")),
    country: decode(h.get("x-vercel-ip-country")),
    lat, lon,
    tz: isZone(tz) ? tz : "UTC",
  });
  return p.success ? { ...p.data, country: p.data.country.toUpperCase(), detected: true } : null;
}

/** When nothing else is known: the chapter's town. */
export function fallbackPlace(): Place {
  return { name: "South Brunswick", region: "NJ", country: "US", lat: 40.38, lon: -74.53, tz: "America/New_York", detected: false };
}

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
