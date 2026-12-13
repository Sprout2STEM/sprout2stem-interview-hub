/**
 * Frame 1's hero object: the sprout, lit from the upper left with a warm rim and a pool of light at
 * its base, and thin white leader lines from its parts to the round's four chapters (the cinema
 * skill's "Station Nine" callouts: a bold label with a lighter line beneath). The plant grows and
 * the lines draw on once (globals.css, .hero-plant). Callouts show on wide screens; phones get the
 * same chapters in the rail below. Drawn on a 760 × 720 plate.
 */
export interface Callout { label: string; detail: string }

export function HeroPlant({ roots, stem, leaves, bud }: { roots: Callout; stem: Callout; leaves: Callout; bud: Callout }) {
  return (
    <div className="hero-plant relative mx-auto aspect-[760/720] w-full max-w-[42rem]">
      <svg viewBox="0 0 760 720" aria-hidden="true" focusable="false" className="absolute inset-0 h-full w-full overflow-visible">
        <defs>
          <linearGradient id="hero-stem" x1="0" x2="1">
            <stop offset="0" stopColor="#2d5a43" />
            <stop offset=".55" stopColor="#5fa77c" />
            <stop offset="1" stopColor="#f5d18a" />
          </linearGradient>
          <linearGradient id="hero-leaf-lit" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#f3d79a" />
            <stop offset=".25" stopColor="#7cc296" />
            <stop offset="1" stopColor="#1f4a35" />
          </linearGradient>
          <linearGradient id="hero-leaf-shade" x1="1" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#4f9a70" />
            <stop offset="1" stopColor="#153626" />
          </linearGradient>
          <radialGradient id="hero-pool" cx=".5" cy=".5" r=".5">
            <stop offset="0" stopColor="rgb(240 182 74 / 0.35)" />
            <stop offset="1" stopColor="rgb(240 182 74 / 0)" />
          </radialGradient>
          <radialGradient id="hero-bud" cx=".35" cy=".3" r=".8">
            <stop offset="0" stopColor="#ffe6a8" />
            <stop offset=".5" stopColor="#f0b64a" />
            <stop offset="1" stopColor="#8a5a12" />
          </radialGradient>
        </defs>

        <ellipse cx="380" cy="640" rx="230" ry="38" fill="url(#hero-pool)" />
        <path d="M210 640 Q380 610 550 640 Q380 676 210 640Z" fill="#0d1a14" />
        <path d="M230 642 Q380 622 530 642" stroke="rgb(240 200 140 / 0.35)" strokeWidth="1.5" fill="none" />

        <path className="plant-stem" pathLength={1} d="M380 642 C378 560 372 470 382 380 C390 300 376 220 382 150" stroke="url(#hero-stem)" strokeWidth="7" fill="none" strokeLinecap="round" />
        <path className="plant-leaf left l1" d="M382 470 C340 455 290 430 270 380 C320 385 365 410 382 470Z" fill="url(#hero-leaf-shade)" />
        <path className="plant-leaf right l2" d="M381 420 C425 410 480 380 498 330 C450 332 400 360 381 420Z" fill="url(#hero-leaf-lit)" />
        <path className="plant-leaf left l3" d="M382 300 C345 290 310 262 298 222 C338 228 370 252 382 300Z" fill="url(#hero-leaf-shade)" />
        <path className="plant-leaf right l4" d="M382 250 C412 242 450 216 460 180 C425 182 394 206 382 250Z" fill="url(#hero-leaf-lit)" />
        <path className="plant-leaf bloom bud" d="M382 160 C370 135 374 110 390 94 C406 112 404 138 382 160Z" fill="url(#hero-bud)" />
        {/* The warm rim light along the lit edges. */}
        <g className="plant-leaf bloom bud" stroke="rgb(255 226 160 / 0.8)" fill="none">
          <path d="M498 330 C450 332 400 360 381 420" strokeWidth="1.6" />
          <path d="M460 180 C425 182 394 206 382 250" strokeWidth="1.4" />
        </g>

        <g className="hidden lg:inline">
          <path className="callout-line c1" pathLength={1} d="M382 628 L310 690 L60 690" />
          <path className="callout-line c2" pathLength={1} d="M324 262 L240 300 L40 300" />
          <path className="callout-line c3" pathLength={1} d="M416 398 L462 440 L720 440" />
          <path className="callout-line c4" pathLength={1} d="M386 128 L480 80 L700 80" />
          <circle className="callout-dot c1" cx="382" cy="628" r="4.5" />
          <circle className="callout-dot c2" cx="324" cy="262" r="4.5" />
          <circle className="callout-dot c3" cx="416" cy="398" r="4.5" />
          <circle className="callout-dot c4" cx="386" cy="128" r="4.5" />
        </g>
      </svg>

      <div className="hidden lg:block">
        <p className="callout left-[7.9%] top-[95.4%]"><b>{roots.label}</b><span>{roots.detail}</span></p>
        <p className="callout left-[5.3%] top-[41.2%]"><b>{stem.label}</b><span>{stem.detail}</span></p>
        <p className="callout right-[5.3%] top-[60.6%] text-right"><b>{leaves.label}</b><span>{leaves.detail}</span></p>
        <p className="callout right-[7.9%] top-[10.6%] text-right"><b>{bud.label}</b><span>{bud.detail}</span></p>
      </div>
    </div>
  );
}
