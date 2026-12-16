import { NextResponse } from "next/server";
import { allow } from "@/lib/auth/rate-limit";
import { clientKey } from "@/lib/request";
import { searchPlaces } from "@/lib/sky/weather";

/** Place search for the clock chip's picker: cities, states and countries matching `q`. */
export async function GET(req: Request) {
  if (!(await allow(`sky:${await clientKey()}`, 60, 600))) return NextResponse.json({ code: "slow_down" }, { status: 429, headers: { "Cache-Control": "no-store" } });
  const q = new URL(req.url).searchParams.get("q") ?? "";
  return NextResponse.json(await searchPlaces(q), { headers: { "Cache-Control": "no-store" } });
}
