import type { ReactNode } from "react";

export interface GrowthStep {
  title: string;
  detail?: ReactNode;
  state: "done" | "current" | "upcoming" | "stopped";
}

const STATE_WORDS = { done: "completed", current: "happening now", upcoming: "not started", stopped: "stopped" } as const;

/**
 * The home page's signature: the round's steps as a botanical growth plate, from seed to bloom, on
 * one ground line. Stems draw upward and leaves unfurl, one plant after another, once as the page
 * opens (globals.css, .growth); with reduced motion they're simply grown. Steps that haven't started
 * are drawn faintly, and the state is also spoken to screen readers. Made for the pine panel.
 */
export function GrowthPlate({ steps, label }: { steps: GrowthStep[]; label: string }) {
  return (
    <ol aria-label={label} className="growth grid grid-cols-1 gap-y-5 sm:grid-cols-2 sm:gap-x-8 lg:grid-cols-4 lg:gap-x-6">
      {steps.map((step, i) => {
        const faint = step.state === "upcoming" || step.state === "stopped";
        return (
          <li key={step.title} className="flex items-end gap-4 lg:block">
            <Plant stage={Math.min(i, 3)} faint={faint} />
            <div className="min-w-0 pb-1 lg:mt-3 lg:pb-0">
              <p className="flex items-baseline gap-2.5">
                <span aria-hidden="true" className="font-serif text-[1.4rem] leading-none font-extrabold text-sun">{i + 1}</span>
                <span className={faint ? "font-bold text-mint" : "font-bold text-white"}>
                  {step.title}
                  <span className="sr-only">, {STATE_WORDS[step.state]}</span>
                </span>
              </p>
              {step.detail && <div className="mt-1.5 text-[0.95rem] leading-snug text-mint">{step.detail}</div>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** Colours for the pine panel (light on dark) and for light pages (dark on light). */
const INK = {
  pine: { stem: "#a8dcb7", leaf: "#6cc287", light: "#a8dcb7", ground: "#c9e6d3" },
  paper: { stem: "#2f8f4e", leaf: "#3fa45f", light: "#8fd3a5", ground: "#12392b" },
} as const;
type Ink = (typeof INK)[keyof typeof INK];

/** A leaf attached at (x, y), reaching left (-1) or right (1). */
function Leaf({ x, y, dir, size, light = false, ink }: { x: number; y: number; dir: -1 | 1; size: number; light?: boolean; ink: Ink }) {
  const s = size;
  const d =
    `M${x} ${y} C${x + dir * s * 0.35} ${y - s * 0.05} ${x + dir * s * 0.85} ${y - s * 0.35} ${x + dir * s} ${y - s * 0.78} ` +
    `C${x + dir * s * 0.55} ${y - s * 0.74} ${x + dir * s * 0.12} ${y - s * 0.46} ${x} ${y}Z`;
  return <path d={d} fill={light ? ink.light : ink.leaf} className={`plant-leaf ${dir < 0 ? "left" : "right"}`} />;
}

function Stem({ d, ink }: { d: string; ink: Ink }) {
  return <path d={d} pathLength={1} stroke={ink.stem} strokeWidth="3" strokeLinecap="round" fill="none" className="plant-stem" />;
}

/**
 * Seed, sprout, sapling, bloom: drawn on a 160 × 150 plate with the ground at y = 128. Still unless
 * it sits in an element that grows it (.growth). "paper" draws it for light pages.
 */
export function Plant({ stage, faint, tone = "pine", className }: { stage: number; faint: boolean; tone?: "pine" | "paper"; className?: string }) {
  const ink = INK[tone];
  return (
    <svg
      viewBox="0 0 160 150"
      aria-hidden="true"
      focusable="false"
      className={`${className ?? "h-[112px] w-[120px] lg:h-[178px] lg:w-[190px]"} shrink-0 ${faint ? "opacity-45" : ""}`}
    >
      {/* Each plant's own patch of ground on narrow screens; wide screens draw one line under all four (globals.css). */}
      <line x1="4" y1="128" x2="156" y2="128" stroke={ink.ground} strokeOpacity={tone === "pine" ? 0.35 : 0.18} strokeWidth="1.5" className={tone === "pine" ? "lg:hidden" : undefined} />
      <g fill={ink.ground} fillOpacity={tone === "pine" ? 0.22 : 0.15}>
        <circle cx="46" cy="137" r="1.6" />
        <circle cx="118" cy="141" r="1.3" />
        <circle cx="98" cy="134" r="1" />
      </g>
      {stage === 0 && (
        <>
          <ellipse cx="78" cy="139" rx="9" ry="6" fill="#d8b25a" transform="rotate(-18 78 139)" />
          <Stem d="M80 143 C82 146 80 148 85 150" ink={ink} />
          <Stem d="M78 134 C78 126 80 120 79 111" ink={ink} />
          <Leaf x={79} y={112} dir={-1} size={10} ink={ink} />
          <Leaf x={79} y={112} dir={1} size={11} light ink={ink} />
        </>
      )}
      {stage === 1 && (
        <>
          <Stem d="M80 128 C80 112 78 100 80 86" ink={ink} />
          <Leaf x={80} y={88} dir={-1} size={22} ink={ink} />
          <Leaf x={80} y={88} dir={1} size={24} light ink={ink} />
        </>
      )}
      {stage === 2 && (
        <>
          <Stem d="M80 128 C80 104 82 82 80 52" ink={ink} />
          <Leaf x={80} y={108} dir={-1} size={18} light ink={ink} />
          <Leaf x={81} y={94} dir={1} size={21} ink={ink} />
          <Leaf x={81} y={77} dir={-1} size={22} ink={ink} />
          <Leaf x={80} y={63} dir={1} size={18} light ink={ink} />
          <Leaf x={80} y={54} dir={-1} size={10} ink={ink} />
          <Leaf x={80} y={54} dir={1} size={10} light ink={ink} />
        </>
      )}
      {stage === 3 && (
        <>
          <Stem d="M80 128 C79 100 82 74 80 44" ink={ink} />
          <Leaf x={80} y={112} dir={1} size={22} ink={ink} />
          <Leaf x={80} y={97} dir={-1} size={25} light ink={ink} />
          <Leaf x={81} y={80} dir={1} size={20} light ink={ink} />
          <Leaf x={81} y={64} dir={-1} size={16} ink={ink} />
          <g className="plant-leaf bloom">
            {[0, 60, 120, 180, 240, 300].map((a) => (
              <circle key={a} cx={80 + 9 * Math.cos((a * Math.PI) / 180)} cy={36 + 9 * Math.sin((a * Math.PI) / 180)} r="7.5" fill="#f4c542" />
            ))}
            <circle cx="80" cy="36" r="5.5" fill="#c78f17" />
          </g>
        </>
      )}
    </svg>
  );
}
