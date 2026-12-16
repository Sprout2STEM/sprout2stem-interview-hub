import { NextResponse } from "next/server";
import { allow } from "@/lib/auth/rate-limit";
import { clientKey } from "@/lib/request";
import { fallbackPlace, placeFromHeaders, placeShape, type Place } from "@/lib/sky/place";
import { placeForZone, skyFor } from "@/lib/sky/weather";

/**
 * The hero's sky for a place: the one given (picked in the clock chip), or a time zone's main city
 * (when the visitor's location is unknown), or where the visitor is (the host's location headers),
 * or the chapter's town. Returns the render to show, the live effect, the words and temperature.
 */
const NO_STORE = { "Cache-Control": "no-store" };

export async function GET(req: Request) {
  if (!(await allow(`sky:${await clientKey()}`, 60, 600))) return NextResponse.json({ code: "slow_down" }, { status: 429, headers: NO_STORE });
  const q = new URL(req.url).searchParams;
  let place: Place | null = null;
  if (q.has("lat") && q.has("lon")) {
    const p = placeShape.safeParse({
      name: q.get("name") ?? "", region: q.get("region") ?? "", country: q.get("country") ?? "",
      lat: Number(q.get("lat")), lon: Number(q.get("lon")), tz: q.get("tz") ?? "",
    });
    if (!p.success) return NextResponse.json({ code: "invalid" }, { status: 400, headers: NO_STORE });
    place = { ...p.data, country: p.data.country.toUpperCase(), detected: false };
  } else if (q.has("tz")) {
    place = await placeForZone(q.get("tz") ?? "");
  }
  place ??= placeFromHeaders(req.headers) ?? fallbackPlace();
  return NextResponse.json(await skyFor(place, new Date()), { headers: NO_STORE });
}
