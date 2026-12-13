import { Art, ART_WIDTHS } from "./art";

/**
 * Frame 1, the hero shot: a Blender render of the plant (art/blender/sprout.py, 3840 × 2160), lit
 * by the amber lamp, with leader-line callouts for the round's four chapters. On wide screens it
 * fills the hero behind the headline (a dark fade keeps the words readable) and the callouts point
 * at the plant's parts, at the spots Blender reported for the camera (percent of the frame). On
 * phones it sits under the headline, cropped to the plant, without callouts. The frame moves a
 * little with the pointer and the scroll (depth-mid) and the lines draw on once.
 */
export interface Callout { label: string; detail: string }

export function HeroShot({ roots, stem, leaves, bud }: { roots: Callout; stem: Callout; leaves: Callout; bud: Callout }) {
  return (
    <div className="hero-plant hero-frame relative aspect-[4/3] w-full sm:aspect-[16/10] lg:aspect-video">
      <div className="depth-mid absolute -inset-[2%]">
        <Art name="hero" widths={ART_WIDTHS.hero} width={3840} height={2160} priority sizes="(min-width: 64rem) 104vw, 104vw"
          className="absolute inset-0" imgClassName="h-full w-full object-cover object-[68%_50%] lg:object-center" />
        <div className="hero-fade absolute inset-0" />
        {/* Leader lines in the frame's own coordinates (1600 × 900 = 16:9), so they land on the plant. */}
        <svg viewBox="0 0 1600 900" preserveAspectRatio="none" aria-hidden="true" focusable="false" className="absolute inset-0 hidden h-full w-full overflow-visible lg:block">
          <path className="callout-line c1" pathLength={1} d="M1054 797 L1120 846 L1420 846" />
          <path className="callout-line c2" pathLength={1} d="M1066 670 L1130 716 L1420 716" />
          <path className="callout-line c3" pathLength={1} d="M1160 537 L1236 586 L1420 586" />
          <path className="callout-line c4" pathLength={1} d="M1056 90 L1132 136 L1420 136" />
          <circle className="callout-dot c1" cx="1054" cy="797" r="4.5" />
          <circle className="callout-dot c2" cx="1066" cy="670" r="4.5" />
          <circle className="callout-dot c3" cx="1160" cy="537" r="4.5" />
          <circle className="callout-dot c4" cx="1056" cy="90" r="4.5" />
        </svg>
        <div className="hidden lg:block">
          {/* All four labels on the open right of the plant, top to bottom: nothing crosses the stem or the headline. */}
          <p className="callout right-[11.25%] top-[94%] text-right"><b>{roots.label}</b><span>{roots.detail}</span></p>
          <p className="callout right-[11.25%] top-[79.6%] text-right"><b>{stem.label}</b><span>{stem.detail}</span></p>
          <p className="callout right-[11.25%] top-[65.1%] text-right"><b>{leaves.label}</b><span>{leaves.detail}</span></p>
          <p className="callout right-[11.25%] top-[15.1%] text-right"><b>{bud.label}</b><span>{bud.detail}</span></p>
        </div>
      </div>
    </div>
  );
}
