import { afterEach, describe, expect, it, vi } from "vitest";
import { fallbackPlace, parsePlaceCookie, placeFromHeaders, type Place } from "@/lib/sky/place";
import { getWeather, searchPlaces, skyFor } from "@/lib/sky/weather";

const tokyo: Place = { name: "Tokyo", region: "Tokyo", country: "JP", lat: 35.69, lon: 139.69, tz: "Asia/Tokyo", detected: false };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("the place", () => {
  it("reads a chosen place from its cookie, and ignores junk", () => {
    const raw = encodeURIComponent(JSON.stringify({ name: "Tokyo", region: "Tokyo", country: "JP", lat: 35.69, lon: 139.69, tz: "Asia/Tokyo" }));
    expect(parsePlaceCookie(raw)).toEqual(tokyo);
    expect(parsePlaceCookie(undefined)).toBeNull();
    expect(parsePlaceCookie("not json")).toBeNull();
    expect(parsePlaceCookie(encodeURIComponent(JSON.stringify({ ...tokyo, tz: "Mars/Olympus" })))).toBeNull();
    expect(parsePlaceCookie(encodeURIComponent(JSON.stringify({ ...tokyo, lat: 500 })))).toBeNull();
  });

  it("finds where the visitor is from the host's location headers", () => {
    const h = new Headers({
      "x-vercel-ip-latitude": "-23.55", "x-vercel-ip-longitude": "-46.63", "x-vercel-ip-city": "S%C3%A3o%20Paulo",
      "x-vercel-ip-country-region": "SP", "x-vercel-ip-country": "BR", "x-vercel-ip-timezone": "America/Sao_Paulo",
    });
    expect(placeFromHeaders(h)).toEqual({ name: "São Paulo", region: "SP", country: "BR", lat: -23.55, lon: -46.63, tz: "America/Sao_Paulo", detected: true });
    expect(placeFromHeaders(new Headers())).toBeNull();
  });

  it("falls back to the chapter's town", () => {
    expect(fallbackPlace()).toMatchObject({ name: "South Brunswick", country: "US", tz: "America/New_York", detected: false });
  });
});

describe("the weather and place search", () => {
  it("doesn't search for one letter", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    expect(await searchPlaces("a")).toEqual([]);
    expect(await searchPlaces("  ")).toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("asks Open-Meteo with rounded coordinates, and gets the current weather", async () => {
    const fetchSpy = vi.fn(async () => new Response(JSON.stringify({ current: { temperature_2m: 7.4, weather_code: 61 } })));
    vi.stubGlobal("fetch", fetchSpy);
    expect(await getWeather(40.3812, -74.5291)).toEqual({ tempC: 7.4, code: 61 });
    const url = String((fetchSpy.mock.calls[0] as unknown[])[0]);
    expect(url).toContain("api.open-meteo.com");
    expect(url).toContain("latitude=40.4");
    expect(url).toContain("longitude=-74.5");
  });

  it("still has a scene when the weather service is down", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    expect(await getWeather(35.69, 139.69)).toBeNull();
    const sky = await skyFor(tokyo, new Date("2026-12-15T03:00:00Z")); // noon in Tokyo
    expect(sky).toMatchObject({ scene: "sky-day-clear", effect: "none", temp: null, phase: "day" });
  });

  it("uses made-up weather and places in test mode", async () => {
    vi.stubEnv("SKY_FAKE", "1");
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("no network in tests"); }));
    expect((await searchPlaces("Tok"))[0]).toMatchObject({ name: "Tokyo", tz: "Asia/Tokyo" });
    expect(await getWeather(47.61, -122.33)).toMatchObject({ code: 63 }); // Seattle: rain
  });
});
