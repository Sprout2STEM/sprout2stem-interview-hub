"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import {
  CAP_COLUMN, capFull, growCap, kick, makeCap, makePiece, PIECE_FOR, shakeCap, spawnCount, stepFlurry, stepPieces, stepThrown,
  visitorSeason, type Cap, type Flurry, type Piece, type Pile, type Season,
} from "@/lib/physics/seasonal";
import { settled, stepSpringWith, type SpringState } from "@/lib/spring";

/**
 * The site-wide seasonal physics (brainstorm #41, #42, #44), on the public pages only (not admin or
 * calls), from one loop that sleeps when nothing moves:
 *   - snow builds up along the top edges of the cards in view in winter (or when the home page's sky
 *     says snow), and hovering a card (tapping on phones) shakes it off in a little shower; drawn on a
 *     canvas above the cards and under the top bar;
 *   - scrolling sends a few things drifting down behind the content (snowflakes, blossom petals,
 *     dandelion fluff or leaves, by the visitor's season), which pile up at the bottom of the page,
 *     resting on the footer, where a fast mouse kicks them up (src/lib/physics/seasonal.ts);
 *   - the sprout in the logo leans into fast scrolling and springs back.
 * With reduced motion the snow caps are drawn still and nothing else moves.
 */
const QUIET = /^\/(admin|call)(\/|$)/;

function placeLat(): number | undefined {
  try {
    const raw = document.cookie.split("; ").find((c) => c.startsWith("hub_place="))?.slice("hub_place=".length);
    if (!raw) return undefined;
    const lat = Number((JSON.parse(decodeURIComponent(raw)) as { lat?: unknown }).lat);
    return Number.isFinite(lat) && Math.abs(lat) <= 90 ? lat : undefined;
  } catch {
    return undefined;
  }
}

const LEAF_COLOURS = ["#c8642a", "#e0a030", "#a33b22", "#8a5a2b", "#d4782f"];
const PETAL_COLOURS = ["#f6c1cf", "#f9d6df", "#f2b3c4", "#fbe3ea"];

export function SiteLife() {
  const pathname = usePathname();
  const back = useRef<HTMLCanvasElement>(null);
  const front = useRef<HTMLCanvasElement>(null);
  const quiet = QUIET.test(pathname);

  useEffect(() => {
    const bc = back.current;
    const fc = front.current;
    if (quiet || !bc || !fc) return;
    const bctx = bc.getContext("2d");
    const fctx = fc.getContext("2d");
    if (!bctx || !fctx) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    const rand = Math.random;
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    const season: Season = visitorSeason(new Date(), tz, placeLat());
    const kind = PIECE_FOR[season];
    bc.dataset.fallSeason = season;

    let w = 0, h = 0, dpr = 1;
    let frame = 0, last = 0, t = 0, onlyCaps = false;
    let lastScroll = window.scrollY, scrollV = 0;
    let falling: Piece[] = [];
    let thrown: Piece[] = [];
    const pile: Pile = { pieces: [], columns: [] };
    let flurries: Flurry[] = [];
    const caps = new Map<HTMLElement, Cap>();
    let cards: HTMLElement[] = [];
    let hoveredCard: HTMLElement | null = null;
    let lean: SpringState = { x: 0, v: 0 };
    let logos: HTMLElement[] = [];
    let pointer = { x: -9999, y: -9999, vx: 0, speed: 0, t: 0 };

    const snowy = () => season === "winter" || document.querySelector<HTMLElement>("[data-hero-weather]")?.dataset.heroWeather === "snow";
    const headerBottom = () => {
      const hd = document.querySelector(".site-header");
      const r = hd?.getBoundingClientRect();
      return r && getComputedStyle(hd!).position === "sticky" ? Math.max(0, r.bottom) : 0;
    };
    // The pile rests on the footer (the bottom of the page), else on the page's bottom edge.
    const floor = () => document.querySelector("body footer")?.getBoundingClientRect().top ?? document.documentElement.scrollHeight - window.scrollY;
    const findCards = () => {
      cards = Array.from(document.querySelectorAll<HTMLElement>("main .card, #main .card")).filter((c) => !c.closest("[data-no-snow]"));
      logos = Array.from(document.querySelectorAll<HTMLElement>(".site-header .sprout-lean"));
    };
    const capFor = (card: HTMLElement, r: DOMRect) => {
      let cap = caps.get(card);
      const radius = parseFloat(getComputedStyle(card).borderTopLeftRadius) || 0;
      const want = Math.max(0, Math.floor((r.width - 2 * radius) / CAP_COLUMN));
      if (!cap || cap.heights.length !== want) {
        cap = makeCap(r.width, radius, reduce.matches);
        caps.set(card, cap);
      }
      return { cap, radius };
    };
    const size = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      w = window.innerWidth;
      h = window.innerHeight;
      for (const c of [bc, fc]) {
        c.width = Math.round(w * dpr);
        c.height = Math.round(h * dpr);
      }
      bctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      fctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const drawPiece = (ctx: CanvasRenderingContext2D, p: Piece, x: number, y: number) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(p.angle);
      const squash = Math.max(0.25, Math.abs(Math.cos(p.flip)));
      if (p.kind === "flake") {
        ctx.globalAlpha = 0.85;
        ctx.fillStyle = "#f4f8fb";
        ctx.beginPath(); ctx.arc(0, 0, p.size / 2, 0, Math.PI * 2); ctx.fill();
      } else if (p.kind === "fluff") {
        ctx.globalAlpha = 0.75;
        ctx.strokeStyle = "#f1f4ef";
        ctx.lineWidth = 0.7;
        ctx.beginPath();
        for (let k = 0; k < 7; k++) { const a = (k / 7) * Math.PI * 2; ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * p.size * 0.6, Math.sin(a) * p.size * 0.6 * squash); }
        ctx.stroke();
        ctx.fillStyle = "#b9a37a";
        ctx.beginPath(); ctx.arc(0, p.size * 0.25, 0.9, 0, Math.PI * 2); ctx.fill();
      } else {
        const colours = p.kind === "leaf" ? LEAF_COLOURS : PETAL_COLOURS;
        ctx.globalAlpha = 0.9;
        ctx.fillStyle = colours[Math.floor(p.hue * colours.length)]!;
        ctx.scale(1, squash);
        ctx.beginPath();
        if (p.kind === "leaf") {
          ctx.moveTo(-p.size, 0);
          ctx.quadraticCurveTo(0, -p.size * 0.7, p.size, 0);
          ctx.quadraticCurveTo(0, p.size * 0.7, -p.size, 0);
        } else ctx.ellipse(0, 0, p.size * 0.6, p.size * 0.38, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    };

    const drawBack = () => {
      bctx.clearRect(0, 0, w, h);
      for (const p of falling) drawPiece(bctx, p, p.x, p.y);
      for (const p of thrown) drawPiece(bctx, p, p.x, p.y);
      const f = floor();
      if (f < h + 60) for (const p of pile.pieces) drawPiece(bctx, p, p.x, f - p.y - 2);
      bctx.globalAlpha = 1;
    };
    let capsShown = 0, snowTotal = 0;
    const drawFront = () => {
      fctx.clearRect(0, 0, w, h);
      capsShown = 0;
      snowTotal = 0;
      if (!snowy()) return;
      const clipTop = headerBottom();
      fctx.save();
      fctx.beginPath();
      fctx.rect(0, clipTop, w, h - clipTop);
      fctx.clip();
      for (const card of cards) {
        const r = card.getBoundingClientRect();
        if (r.top < clipTop - 8 || r.top > h + 8 || r.right < 0 || r.left > w || r.width < 40) continue;
        const { cap, radius } = capFor(card, r);
        const total = cap.heights.reduce((s, v) => s + v, 0);
        if (total < 0.5) continue;
        capsShown++;
        snowTotal += total;
        fctx.fillStyle = "#eef4f8";
        fctx.globalAlpha = 0.95;
        fctx.beginPath();
        const x0 = r.left + radius;
        fctx.moveTo(x0 - 2, r.top + 1);
        cap.heights.forEach((v, i) => {
          const prev = cap.heights[i - 1] ?? v, next = cap.heights[i + 1] ?? v;
          fctx.lineTo(x0 + (i + 0.5) * CAP_COLUMN, r.top - (prev + 2 * v + next) / 4);
        });
        fctx.lineTo(x0 + cap.heights.length * CAP_COLUMN + 2, r.top + 1);
        fctx.closePath();
        fctx.fill();
      }
      fctx.fillStyle = "#f4f8fb";
      for (const f of flurries) {
        fctx.globalAlpha = Math.max(0, 1 - f.fell / 120);
        fctx.beginPath(); fctx.arc(f.x, f.y, f.r, 0, Math.PI * 2); fctx.fill();
      }
      fctx.restore();
      fctx.globalAlpha = 1;
    };
    const report = () => {
      bc.dataset.falling = String(falling.length + thrown.length);
      bc.dataset.pile = String(pile.pieces.length);
      fc.dataset.caps = String(capsShown);
      fc.dataset.snow = String(Math.round(snowTotal));
      fc.dataset.flurry = String(flurries.length);
      fc.dataset.lean = lean.x.toFixed(2);
    };

    const tick = (now: number) => {
      frame = 0;
      // While only the snow is building up, a dozen frames a second is plenty.
      if (onlyCaps && last && now - last < 80) { frame = requestAnimationFrame(tick); return; }
      const dt = last ? Math.min((now - last) / 1000, 1) : 1 / 60;
      last = now;
      t += dt;
      const sy = window.scrollY;
      const scrolled = sy - lastScroll;
      lastScroll = sy;
      scrollV += (scrolled / Math.max(dt, 0.001) - scrollV) * 0.25;
      if (Math.abs(scrolled) < 0.5) scrollV *= Math.exp(-dt / 0.12);
      let busy = false;
      if (!reduce.matches) {
        // Things drift down as you scroll, blown by it, and move a little with the page.
        const n = spawnCount(scrollV, dt, falling.length, rand);
        for (let i = 0; i < n; i++) falling.push(makePiece(kind, w, rand, true));
        for (const p of falling) p.y -= scrolled * 0.3;
        const wind = Math.max(-240, Math.min(240, scrollV * 0.15));
        falling = stepPieces(falling, pile, dt, { w, floor: floor(), viewH: h, wind, t });
        if (thrown.length) {
          const r = stepThrown(thrown, dt);
          thrown = r.flying;
          falling = falling.concat(r.falling);
        }
        // Snow caps build up on the cards in view.
        if (snowy()) {
          const top = headerBottom();
          for (const card of cards) {
            const r = card.getBoundingClientRect();
            if (r.top < top - 8 || r.top > h || r.width < 40) continue;
            const { cap } = capFor(card, r);
            if (!capFull(cap)) {
              growCap(cap, dt, t, rand);
              busy = true;
            }
          }
        }
        if (flurries.length) flurries = stepFlurry(flurries, dt);
        // The logo's sprout leans into fast scrolling.
        lean = stepSpringWith(lean, Math.max(-12, Math.min(12, scrollV * 0.012)), dt, 120, 0.35);
        for (const l of logos) l.style.setProperty("rotate", `${lean.x.toFixed(2)}deg`);
        const moving = falling.length > 0 || thrown.length > 0 || flurries.length > 0 || !settled(lean, 0, 0.05) || Math.abs(scrollV) > 5;
        onlyCaps = busy && !moving;
        busy ||= moving;
      }
      drawBack();
      drawFront();
      report();
      if (busy) frame = requestAnimationFrame(tick);
      else last = 0;
    };
    const wake = () => {
      onlyCaps = false;
      if (!frame) frame = requestAnimationFrame(tick);
    };

    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || reduce.matches) return;
      const now = performance.now();
      const dt = Math.max(1, now - pointer.t) / 1000;
      const vx = dt < 0.2 ? (e.clientX - pointer.x) / dt : 0;
      const speed = dt < 0.2 ? Math.hypot(e.clientX - pointer.x, e.clientY - pointer.y) / dt : 0;
      pointer = { x: e.clientX, y: e.clientY, vx, speed, t: now };
      // A fast mouse through the pile kicks it up.
      const f = floor();
      if (pile.pieces.length && f < h + 20) {
        const up = kick(pile, pointer, f, rand);
        if (up.length) {
          thrown = thrown.concat(up);
          wake();
        }
      }
    };
    const shake = (card: HTMLElement) => {
      const cap = caps.get(card);
      if (!cap || reduce.matches || !snowy()) return;
      if (cap.heights.reduce((s, v) => s + v, 0) / Math.max(1, cap.heights.length) < 0.25) return; // barely any snow yet
      const r = card.getBoundingClientRect();
      const radius = parseFloat(getComputedStyle(card).borderTopLeftRadius) || 0;
      flurries = flurries.concat(shakeCap(cap, r.left, r.top, radius, t, rand));
      wake();
    };
    const onOver = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const card = (e.target as Element | null)?.closest?.(".card") as HTMLElement | null;
      if (card !== hoveredCard) {
        hoveredCard = card;
        if (card) shake(card);
      }
    };
    const onDown = (e: PointerEvent) => {
      if (e.pointerType === "mouse") return;
      const card = (e.target as Element | null)?.closest?.(".card") as HTMLElement | null;
      if (card) shake(card);
    };

    size();
    findCards();
    const mo = new MutationObserver(() => findCards());
    const main = document.getElementById("main") ?? document.body;
    mo.observe(main, { childList: true, subtree: true });
    window.addEventListener("scroll", wake, { passive: true });
    const onResize = () => { size(); wake(); };
    window.addEventListener("resize", onResize);
    window.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("pointerover", onOver, { passive: true });
    document.addEventListener("pointerdown", onDown, { passive: true });
    wake();
    return () => {
      cancelAnimationFrame(frame);
      mo.disconnect();
      window.removeEventListener("scroll", wake);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerover", onOver);
      document.removeEventListener("pointerdown", onDown);
      for (const l of logos) l.style.removeProperty("rotate");
    };
  }, [quiet, pathname]);

  if (quiet) return null;
  return (
    <>
      <canvas ref={back} aria-hidden="true" className="site-back" />
      <canvas ref={front} aria-hidden="true" className="site-front" />
    </>
  );
}
