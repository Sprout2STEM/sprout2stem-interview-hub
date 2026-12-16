"use client";

import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore, type AnimationEvent } from "react";
import { Art, ART_WIDTHS } from "./art";
import { BloomFrames, useBloom } from "./clover-bloom";
import { SkyFog, useReducedMotion } from "@/components/fx/weather";
import { HeroLife } from "@/components/fx/hero-life";
import { RollingTime } from "./rolling-time";
import { TiltButton } from "./tilt-button";
import { PLACE_COOKIE, placeLabel, type Place } from "@/lib/sky/label";
import type { SkyState } from "@/lib/sky/weather";

/**
 * Frame 1, the hero: a Blender render of a clover patch (art/blender/clover.py) under the sky of a
 * place, with leader-line callouts for the round's four chapters. The place is where the visitor
 * is (or one they chose); the render follows its time of day and weather, rain or snow falls over
 * it, and a chip shows the place's live clock (its digits roll), date and weather; it opens a place search.
 * The weather, fireflies, the bee and the rest of the hero's motion are drawn by fx/hero-life.tsx.
 * The server picks the first scene (page.tsx); this checks again every 15 minutes and fades
 * between scenes.
 */
export interface Callout { label: string; detail: string }

const second = (cb: () => void) => {
  const id = setInterval(cb, 1000);
  return () => clearInterval(id);
};
// 0 on the server and while hydrating, so the clock appears only once the browser runs it.
const useSecond = () => useSyncExternalStore(second, () => Math.floor(Date.now() / 1000), () => 0);

const query = (p: Place) =>
  `?${new URLSearchParams({ lat: String(p.lat), lon: String(p.lon), tz: p.tz, name: p.name, region: p.region, country: p.country })}`;
const remember = (p: Place | null) => {
  const secure = location.protocol === "https:" ? "; secure" : "";
  document.cookie = p
    ? `${PLACE_COOKIE}=${encodeURIComponent(JSON.stringify({ name: p.name, region: p.region, country: p.country, lat: p.lat, lon: p.lon, tz: p.tz }))}; path=/; max-age=31536000; samesite=lax${secure}`
    : `${PLACE_COOKIE}=; path=/; max-age=0; samesite=lax${secure}`;
};

export function HeroSky({ initial, chosen, roots, stem, leaves, bloom }: {
  initial: SkyState; chosen: boolean; roots: Callout; stem: Callout; leaves: Callout; bloom: Callout;
}) {
  const [sky, setSky] = useState(initial);
  const [layers, setLayers] = useState<string[]>([initial.scene]);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Place[] | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const reduce = useReducedMotion();
  const { level: bloomLevel, hit: bloomHit } = useBloom(reduce);
  const now = useSecond();
  const chipArea = useRef<HTMLDivElement>(null);
  const depthRef = useRef<HTMLDivElement>(null);
  const labelsRef = useRef<HTMLDivElement>(null);
  const placeRef = useRef(initial.place);

  const show = (next: SkyState) => {
    placeRef.current = next.place;
    setSky(next);
    // The new scene fades in over the old one (or simply replaces it, with reduced motion).
    setLayers((l) => (l[l.length - 1] === next.scene ? l : reduce ? [next.scene] : [l[l.length - 1]!, next.scene]));
  };
  const load = async (search: string) => {
    try {
      const res = await fetch(`/api/sky${search}`, { cache: "no-store" });
      if (!res.ok) return setNote(res.status === 429 ? "Too many changes. Wait a few minutes." : "Couldn't reach the weather. Try again.");
      setNote(null);
      show((await res.json()) as SkyState);
    } catch {
      setNote("Couldn't reach the weather. Try again.");
    }
  };
  const refine = () => {
    // Location unknown: the browser's own time zone stands in, via its main city.
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz && tz !== placeRef.current.tz) void load(`?tz=${encodeURIComponent(tz)}`);
  };

  // On arrival: a visitor whose location isn't known gets their time zone's main city.
  const arrive = useEffectEvent(() => {
    if (!chosen && !initial.place.detected) refine();
  });
  useEffect(() => arrive(), []);

  // Every 15 minutes, and when the tab comes back after a while, check the sky again.
  const recheck = useEffectEvent(() => void load(query(placeRef.current)));
  useEffect(() => {
    let lastCheck = Date.now();
    const check = () => {
      lastCheck = Date.now();
      recheck();
    };
    const timer = setInterval(check, 15 * 60_000);
    const onVis = () => { if (!document.hidden && Date.now() - lastCheck > 5 * 60_000) check(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", onVis); };
  }, []);

  // Place search, a moment after typing stops.
  useEffect(() => {
    if (!open) return;
    const term = q.trim();
    if (term.length < 2) return;
    const id = setTimeout(async () => {
      try {
        const res = await fetch(`/api/sky/places?q=${encodeURIComponent(term)}`, { cache: "no-store" });
        setResults(res.ok ? ((await res.json()) as Place[]) : []);
      } catch {
        setResults([]);
      }
    }, 300);
    return () => clearTimeout(id);
  }, [q, open]);

  // Escape or a click elsewhere closes the picker.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    const onDown = (e: PointerEvent) => { if (!chipArea.current?.contains(e.target as Node)) setOpen(false); };
    window.addEventListener("keydown", onKey); window.addEventListener("pointerdown", onDown);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("pointerdown", onDown); };
  }, [open]);

  const close = () => { setOpen(false); setQ(""); setResults(null); };
  const pick = async (p: Place) => {
    remember(p);
    close();
    await load(query(p));
  };
  const backToMine = async () => {
    remember(null);
    close();
    await load("");
    if (!placeRef.current.detected) refine();
  };
  const faded = (e: AnimationEvent) => { if (e.target === e.currentTarget) setLayers((l) => l.slice(-1)); };

  const tz = sky.place.tz;
  const time = now ? new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit", second: "2-digit" }).format(now * 1000) : "";
  const date = now ? new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", month: "short", day: "numeric" }).format(now * 1000) : "";
  const label = placeLabel(sky.place);
  const weather = [sky.words, sky.temp].filter(Boolean).join(" · ");

  return (
    <div data-hero-weather={sky.effect} className="hero-plant hero-frame relative aspect-[4/3] w-full sm:aspect-[16/10] lg:aspect-auto lg:h-[clamp(34rem,calc(100svh-4rem),56.25vw)]">
      <div ref={depthRef} className="depth-mid absolute -inset-[2%]">
        {/* The 16:9 render: covering the frame on narrower screens (anchored right of centre, on the clover), centred on wide ones
            (the hero is never taller than the screen). Its edges dissolve into the page, and a light grade keeps every sky in the site's colours. */}
        <div className="sky-stage sky-blend">
          {layers.map((name, i) => (
            <div key={name} className={`sky-layer absolute inset-0 ${i > 0 ? "sky-in" : ""}`} onAnimationEnd={faded}>
              <Art name={name} widths={ART_WIDTHS.hero} width={3840} height={2160} priority sizes="(min-width: 64rem) 104vw, (min-width: 40rem) 116vw, 140vw"
                className="sky-photo absolute inset-0" imgClassName="block h-full w-full" />
              <BloomFrames scene={name} level={bloomLevel} />
            </div>
          ))}
          {sky.effect === "fog" && <SkyFog />}
          <HeroLife effect={sky.effect} phase={sky.phase} bloom={bloomLevel} depthRef={depthRef} labelsRef={labelsRef} />
          <div aria-hidden="true" className="sky-tint absolute inset-0" />
          <div aria-hidden="true" className="sky-lamp absolute inset-0" />
          <div className="hero-fade absolute inset-0" />
        </div>
        {/* The callouts and the flower's hover area, on the same box but not faded. */}
        <div ref={labelsRef} className="sky-stage pointer-events-none">
          {/* Leader lines in the picture's own coordinates (1600 × 900 = 16:9), at the points Blender reported. */}
          <svg viewBox="0 0 1600 900" preserveAspectRatio="none" aria-hidden="true" focusable="false" className="absolute inset-0 hidden h-full w-full overflow-visible lg:block">
            <path className="callout-line c1" pathLength={1} d="M1122 846 L1180 878 L1520 878" />
            <path className="callout-line c2" pathLength={1} d="M1115 674 L1180 730 L1520 730" />
            <path className="callout-line c3" pathLength={1} d="M1182 533 L1250 570 L1520 570" />
            <path className="callout-line c4" pathLength={1} d="M1299 272 L1350 230 L1520 230" />
            <circle className="callout-dot c1" cx="1122" cy="846" r="4.5" />
            <circle className="callout-dot c2" cx="1115" cy="674" r="4.5" />
            <circle className="callout-dot c3" cx="1182" cy="533" r="4.5" />
            <circle className="callout-dot c4" cx="1299" cy="272" r="4.5" />
          </svg>
          <div className="hidden lg:block">
            {/* All four labels on the open right of the clover, top to bottom: nothing crosses the plant or the headline. */}
            <p className="callout right-[5%] top-[97.6%] text-right"><b>{roots.label}</b><span>{roots.detail}</span></p>
            <p className="callout right-[5%] top-[81.1%] text-right"><b>{stem.label}</b><span>{stem.detail}</span></p>
            <p className="callout right-[5%] top-[63.3%] text-right"><b>{leaves.label}</b><span>{leaves.detail}</span></p>
            <p className="callout right-[5%] top-[25.6%] text-right"><b>{bloom.label}</b><span>{bloom.detail}</span></p>
          </div>
          {/* Hover over the flower (or tap it) and it opens. */}
          <div data-flower data-bloom={bloomLevel} className="bloom-hit pointer-events-auto absolute" {...bloomHit} />
        </div>
      </div>

      <TiltButton />

      {/* The place's clock and weather; it opens the place search. On phones at the frame's top left, on wide screens at the picture's top right. */}
      <div className="sky-stage pointer-events-none z-20 max-lg:contents">
      <div ref={chipArea} className="pointer-events-auto absolute top-[4%] left-[3%] z-20 w-[min(15rem,calc(100%-6%))] sm:w-[17rem] lg:top-[3.5%] lg:right-[3%] lg:left-auto">
        <button type="button" aria-expanded={open} aria-controls={open ? "sky-picker" : undefined} onClick={() => (open ? close() : setOpen(true))}
          className="sky-chip w-full">
          {/* Named by what it shows (so speech users can say what they see): "Weather and time for <place>. Change place. 3:04:05 PM …" */}
          <span className="flex items-center justify-between gap-2">
            <span className="truncate text-[0.82rem] font-bold"><span className="sr-only">Weather and time for </span>{label}<span className="sr-only">. </span></span>
            <span className="text-[0.72rem] text-ink-3">Change<span className="sr-only"> place. </span></span>
          </span>
          <span className="mt-1 flex items-baseline gap-2">
            <span data-clock className="sr-only">{time}</span>
            <span className="font-serif text-[1.35rem] leading-none tabular-nums sm:text-[1.6rem]">{time && <RollingTime text={time} />}</span>
            <span className="text-[0.78rem] text-ink-2">{date}</span>
          </span>
          {weather && <span className="mt-1.5 block text-[0.84rem] text-ink-2">{weather}</span>}
        </button>
        <p className="mt-1.5 flex">
          <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer" className="sky-credit">Weather: Open-Meteo</a>
        </p>
        {note && <p role="status" className="mt-1.5 rounded-lg bg-danger-tint px-2.5 py-1.5 text-[0.8rem] text-danger">{note}</p>}
        {open && (
          <div id="sky-picker" role="dialog" aria-label="Choose a place" className="sky-picker mt-2">
            <label htmlFor="sky-search" className="block text-sm font-semibold">Search for a place</label>
            <input id="sky-search" className="input-base mt-1.5" placeholder="City, state or country" autoComplete="off" autoFocus
              value={q} onChange={(e) => { setQ(e.target.value); if (e.target.value.trim().length < 2) setResults(null); }} />
            {results && (
              <ul className="mt-2 max-h-56 space-y-1 overflow-y-auto">
                {results.length === 0 && <li className="px-2 py-1.5 text-sm text-ink-3">No places found.</li>}
                {results.map((p) => (
                  <li key={`${p.name}-${p.lat}-${p.lon}`}>
                    <button type="button" onClick={() => void pick(p)} className="sky-result">
                      {p.name}
                      <span className="block text-xs text-ink-3">{[p.region !== p.name ? p.region : "", p.country].filter(Boolean).join(", ")}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <button type="button" onClick={() => void backToMine()} className="sky-mine mt-3">Use my location</button>
          </div>
        )}
      </div>
      </div>
    </div>
  );
}
