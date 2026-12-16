# Clover Under the Visitor's Sky Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Blender clover hero whose time of day and weather follow a detected or chosen place, with a live clock and a place picker.

**Architecture:** Blender pre-renders 12 hero states and 4 card stages. Pure rules (`src/lib/sky/rules.ts`) turn a place, its weather code and the time into a scene; the server finds the place (cookie, else Vercel IP headers, else a fallback) and the weather (Open-Meteo, server-side, faked in tests); a client hero swaps scenes, animates precipitation, ticks the clock and offers the picker.

**Tech Stack:** Blender 5.3 (Cycles/OptiX), sharp, Next.js 16 route handlers, React 19, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-15-clover-live-sky-design.md`

## Global Constraints

- Scene names: `sky-<dawn|day|golden|dusk|night>-<clear|overcast>`, `sky-day-snow`, `sky-night-snow`; cards `clover-0..3`.
- WMO mapping: 0–2 clear; 3 overcast; 45/48 overcast+fog; 51–57 overcast+drizzle; 61–67, 80–82 overcast+rain; 71–77, 85–86 snow+snow; 95–99 overcast+storm.
- Phases: dawn = sunrise ±45 min; golden = 75 min before sunset; dusk = sunset to +45 min; day between; night otherwise. Snow uses `sky-day-snow` for dawn/day/golden, `sky-night-snow` for dusk/night.
- Open-Meteo only from the server; coordinates rounded to 0.1°; 2.5 s timeout; weather cached 15 min; credit "Weather: Open-Meteo" visible with the chip.
- Cookie `hub_place` (JSON: name, region, country, lat, lon, tz), validated; °F when country is US, else °C.
- Classes only (CSP); precipitation off with reduced motion; canvas paused off-screen and in hidden tabs.

## Review Focus

- A cookie with junk or an impossible time zone falls back to detection instead of crashing (Task 3 test).
- Polar places with no sunrise/sunset that day get day or night, not an error (Task 2 test: Tromsø in December → night all day).
- Weather service slow or down: page still renders with the time-of-day scene (Task 3 test with fake failure).
- Place search with an empty or 1-letter query returns nothing without calling the service (Task 3 test).
- Clock in a place whose offset differs from the browser's shows that place's time, not the browser's (Task 4 e2e: Tokyo).

---

### Task 1: The clover scene and renders
**Files:** Create `art/blender/clover.py`; outputs to scratch, then `public/art/` via `scripts/build-art.mjs` (extend `SIZES`).
- [ ] Model: soil (as sprout.py), clover patch (trifoliate leaves with the pale V mark, long petioles), one four-leaf clover in focus, a white flower head; `--time`, `--sky`, `--stage`, `--frame`; print `POINTS` for roots, stem, leaves, bloom.
- [ ] Test-render at 1280, check by eye (realism, framing, left side calm for the headline); fix.
- [ ] Render 12 hero states at 3840 and 4 cards at 1600 in the background; build web sizes.

### Task 2: Sky rules (pure)
**Files:** `src/lib/sky/rules.ts`; Test `tests/unit/sky-rules.test.ts`.
**Produces:** `weatherOf(code: number | null): { sky: "clear" | "overcast" | "snow"; effect: "none" | "fog" | "drizzle" | "rain" | "snow" | "storm"; words: string }`; `sunTimes(date: Date, lat: number, lon: number): { sunrise: Date; sunset: Date } | { polar: "day" | "night" }`; `phaseAt(now: Date, lat: number, lon: number): Phase`; `sceneName(phase: Phase, sky): string`; `tempLabel(c: number, country: string): string`.
- [ ] Tests: New York 2026-12-15 sunrise 07:13 ± 3 min and sunset 16:30 ± 3 min (EST); Tromsø 2026-12-15 → polar night; phase boundaries (sunrise−46 min night, −44 dawn; sunset−74 golden; +46 night); codes 0, 3, 45, 55, 63, 73, 96, null; `tempLabel(5, "US") = "41°F"`, `tempLabel(5, "GB") = "5°C"`; scene names per constraints.
- [ ] Run → FAIL; implement (NOAA solar position); run → PASS; commit.

### Task 3: Place and weather on the server
**Files:** `src/lib/sky/place.ts`, `src/lib/sky/weather.ts`, `src/app/api/sky/route.ts`, `src/app/api/sky/places/route.ts`; Test `tests/unit/sky-place.test.ts`.
**Produces:** `type Place = { name: string; region: string; country: string; lat: number; lon: number; tz: string; detected: boolean }`; `parsePlaceCookie(raw?: string): Place | null`; `placeFromHeaders(h: Headers): Place | null`; `fallbackPlace(): Place` (South Brunswick, NJ); `getWeather(lat, lon): Promise<{ tempC: number; code: number } | null>`; `searchPlaces(q: string): Promise<Place[]>`; `skyFor(place: Place, now: Date): Promise<SkyState>` where `SkyState = { place: Place; scene: string; effect; words: string; temp: string | null; phase }`.
- [ ] Tests: cookie junk / bad tz → null; valid cookie round-trips; headers → place (URL-decoded city); missing headers → null; `searchPlaces("a")` → [] without fetching; fake mode returns fixtures; a failing fetch → `getWeather` null and `skyFor` still has a scene.
- [ ] Routes: `GET /api/sky?lat&lon&tz&name&region&country` (or none = detected) → `SkyState`; `GET /api/sky/places?q=` → `Place[]`; both rate-limited (60 / 10 min per client) and `Cache-Control: no-store`.
- [ ] Run → PASS; commit.

### Task 4: The hero
**Files:** `src/components/cinema/hero-sky.tsx` (client: crossfade, clock chip, picker), `src/components/fx/weather.tsx` (canvas rain/drizzle/snow/storm + fog layer), modify `hero-shot.tsx` (scene prop, Bloom label, new points), `src/app/(public)/page.tsx` (server sky), `rail.tsx` (clover cards), privacy page, `globals.css`; Test `tests/e2e/sky.spec.ts`; e2e server sets `SKY_FAKE=1`.
- [ ] e2e: hero image is `/art/sky-…` matching the fake weather; clock shows seconds that change; picker search "Tokyo" (fake) → pick → chip says Tokyo, clock shows Tokyo time (hour = UTC+9), scene updates, cookie set; reload keeps Tokyo; "Use my location" clears; rain effect canvas present for a rainy fake place and absent with reduced motion; credit link visible.
- [ ] Run → FAIL; implement; run cinema/look/a11y/csp/responsive + sky → PASS; commit.

### Task 5: Docs, checks, live
- [ ] HANDOVER/ARCHITECTURE/SECURITY lines; `npm run check`; full browser suite; merge; deploy (no migration).
