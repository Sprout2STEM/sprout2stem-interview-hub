import { describe, expect, it } from "vitest";
import { phaseAt, sceneName, sunTimes, tempLabel, weatherOf } from "@/lib/sky/rules";

const NYC = { lat: 40.71, lon: -74.01 };
const minutes = (d: Date, hh: number, mm: number, utcOffset: number) => Math.abs(d.getTime() - Date.UTC(2026, 11, 15, hh - utcOffset, mm)) / 60_000;

describe("sunrise and sunset", () => {
  it("knows New York's day in mid-December (7:13 AM to 4:30 PM, Eastern)", () => {
    const t = sunTimes(new Date("2026-12-15T17:00:00Z"), NYC.lat, NYC.lon);
    if ("polar" in t) throw new Error("not polar");
    expect(minutes(t.sunrise, 7, 13, -5)).toBeLessThan(4);
    expect(minutes(t.sunset, 16, 30, -5)).toBeLessThan(4);
  });

  it("knows the same day whether it's 3 AM or 11 PM there", () => {
    const early = sunTimes(new Date("2026-12-15T08:00:00Z"), NYC.lat, NYC.lon);
    const late = sunTimes(new Date("2026-12-16T04:00:00Z"), NYC.lat, NYC.lon);
    if ("polar" in early || "polar" in late) throw new Error("not polar");
    expect(Math.abs(early.sunset.getTime() - late.sunset.getTime())).toBeLessThan(60_000);
  });

  it("knows the sun doesn't rise in Tromsø in December", () => {
    expect(sunTimes(new Date("2026-12-15T12:00:00Z"), 69.65, 18.96)).toEqual({ polar: "night" });
    expect(phaseAt(new Date("2026-12-15T12:00:00Z"), 69.65, 18.96)).toBe("night");
  });
});

describe("the part of the day", () => {
  const t = sunTimes(new Date("2026-12-15T17:00:00Z"), NYC.lat, NYC.lon);
  if ("polar" in t) throw new Error("not polar");
  const at = (base: Date, mins: number) => phaseAt(new Date(base.getTime() + mins * 60_000), NYC.lat, NYC.lon);
  it("dawn is 45 minutes either side of sunrise", () => {
    expect(at(t.sunrise, -46)).toBe("night");
    expect(at(t.sunrise, -44)).toBe("dawn");
    expect(at(t.sunrise, 44)).toBe("dawn");
    expect(at(t.sunrise, 46)).toBe("day");
  });
  it("golden hour is the 75 minutes before sunset, dusk the 45 after", () => {
    expect(at(t.sunset, -76)).toBe("day");
    expect(at(t.sunset, -74)).toBe("golden");
    expect(at(t.sunset, 1)).toBe("dusk");
    expect(at(t.sunset, 46)).toBe("night");
  });
});

describe("the weather", () => {
  it("turns weather codes into a sky, an effect and words", () => {
    expect(weatherOf(0)).toEqual({ sky: "clear", effect: "none", words: "Clear" });
    expect(weatherOf(2)).toMatchObject({ sky: "clear", effect: "none" });
    expect(weatherOf(3)).toEqual({ sky: "overcast", effect: "none", words: "Overcast" });
    expect(weatherOf(45)).toMatchObject({ sky: "overcast", effect: "fog" });
    expect(weatherOf(55)).toMatchObject({ sky: "overcast", effect: "drizzle" });
    expect(weatherOf(63)).toEqual({ sky: "overcast", effect: "rain", words: "Rain" });
    expect(weatherOf(81)).toMatchObject({ sky: "overcast", effect: "rain" });
    expect(weatherOf(73)).toEqual({ sky: "snow", effect: "snow", words: "Snow" });
    expect(weatherOf(96)).toMatchObject({ sky: "overcast", effect: "storm" });
    expect(weatherOf(null)).toEqual({ sky: "clear", effect: "none", words: "" });
  });

  it("picks the render for the part of the day and the sky", () => {
    expect(sceneName("golden", "clear")).toBe("sky-golden-clear");
    expect(sceneName("night", "overcast")).toBe("sky-night-overcast");
    expect(sceneName("dawn", "snow")).toBe("sky-day-snow");
    expect(sceneName("dusk", "snow")).toBe("sky-night-snow");
  });

  it("shows Fahrenheit in the US and Celsius elsewhere", () => {
    expect(tempLabel(5, "US")).toBe("41°F");
    expect(tempLabel(5, "GB")).toBe("5°C");
    expect(tempLabel(-3.6, "JP")).toBe("-4°C");
  });
});
