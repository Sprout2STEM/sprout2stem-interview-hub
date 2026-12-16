# A clover under the visitor's own sky (design)

Owner's request (2026-12-15): "using Blender, rather than an unbloomed flower, make it a clover",
4K, with the weather, date and time following the visitor's location (default: where they are now,
not necessarily Eastern time), changeable to any state, country or place, and a live clock for the
chosen place. Approved with "Yes, build it".

## What visitors see

- **The clover**: a Blender render of a white clover patch in the dark soil, a four-leaf clover in
  focus, a small white clover flower. Callouts: Roots · I, Leaves · II, Stem · III, Bloom · IV. The
  chapter cards follow the clover from seed to bloom.
- **Their sky**: the hero shows the render for the place's time of day (dawn, day, golden hour,
  dusk, night) and sky (clear, overcast, snow on the ground); rain, drizzle, falling snow, fog and
  lightning are animated live over it. It re-checks every 15 minutes and fades between scenes.
- **The clock chip** in the hero: place, live time with seconds, date, weather and temperature
  (°F in the US, °C elsewhere), and "Weather: Open-Meteo" credit.
- **The place picker**: search any city, state or country; picking one changes the clock, weather
  and scene and is remembered in that browser (a cookie); "Use my location" goes back.
- Fallbacks: no detected location → the browser's own time zone (its main city); weather service
  down → the scene still follows the time of day (sun times are computed on the server).
- Reduced motion: no falling rain or snow (fog stays as a still layer), no crossfade.

## Rules

- Default location: approximate, city-level, from the hosting's own IP lookup (Vercel's
  `x-vercel-ip-*` request headers). No popup, nothing stored.
- Weather and place search: Open-Meteo (free, no key, non-commercial use, CC BY 4.0 credit shown),
  always called by the Hub's server, never the browser; coordinates rounded to 0.1° (about 10 km).
- The privacy notice gains one sentence about this.
- Free: no paid service; images made ahead of time (AVIF and WebP), no image service.

## Approaches considered

1. **Pre-rendered states + live precipitation (chosen):** Blender quality, one image per visit,
   works on phones; rain and snow move.
2. **Real-time 3D in the browser:** would react to everything, but looks game-like rather than
   rendered, and is heavy on phones.
3. **One render with colour filters for time and weather:** cheap, but night or snow made by
   tinting looks fake.

## Builder's calls

- Scene: `art/blender/clover.py` (`--stage 0..3`, `--frame hero|card`, `--time dawn|day|golden|dusk|night`,
  `--sky clear|overcast|snow`), 12 hero renders (5 times × clear/overcast, plus snow by day and night)
  and 4 card renders (golden, clear).
- Mapping (WMO weather codes): 0–2 clear; 3 overcast; 45/48 overcast + fog; 51–57 overcast +
  drizzle; 61–67, 80–82 overcast + rain; 71–77, 85–86 snow + falling snow; 95–99 overcast + storm.
  Phases: dawn = sunrise ± 45 min; golden = the 75 min before sunset; dusk = sunset to +45 min;
  day between; night otherwise.
- Pure rules in `src/lib/sky/` (unit-tested); server fetchers with a fake mode for tests
  (`SKY_FAKE=1`); routes `/api/sky` and `/api/sky/places`, rate-limited.
