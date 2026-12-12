import type { Season } from "@/lib/season";

/**
 * A quiet seasonal touch in the corner of the home panel: frost in winter, blossoms in spring, sun
 * in summer, leaves in autumn. Still and decorative; the text always sits above it.
 */
export function SeasonDecor({ season }: { season: Season }) {
  return (
    <div aria-hidden="true" data-season={season} className="pointer-events-none absolute top-5 right-5 w-28 opacity-70 sm:top-8 sm:right-8 sm:w-44 lg:w-56">
      <svg viewBox="0 0 220 160" className="h-auto w-full">
        {season === "winter" && <Frost />}
        {season === "spring" && <Blossoms />}
        {season === "summer" && <Sun />}
        {season === "autumn" && <Leaves />}
      </svg>
    </div>
  );
}

function Flake({ x, y, r, o }: { x: number; y: number; r: number; o: number }) {
  return (
    <g transform={`translate(${x} ${y})`} stroke="#e6f3ff" strokeOpacity={o} strokeWidth="1.6" strokeLinecap="round" fill="none">
      {[0, 60, 120].map((a) => (
        <g key={a} transform={`rotate(${a})`}>
          <path d={`M${-r} 0H${r}`} />
          <path d={`M${r * 0.55} 0l${r * 0.22} ${-r * 0.22}M${r * 0.55} 0l${r * 0.22} ${r * 0.22}M${-r * 0.55} 0l${-r * 0.22} ${-r * 0.22}M${-r * 0.55} 0l${-r * 0.22} ${r * 0.22}`} />
        </g>
      ))}
    </g>
  );
}

function Frost() {
  return (
    <>
      <Flake x={182} y={36} r={18} o={0.55} />
      <Flake x={132} y={66} r={11} o={0.4} />
      <Flake x={200} y={104} r={9} o={0.35} />
      <Flake x={150} y={128} r={6} o={0.3} />
    </>
  );
}

function Blossom({ x, y, r }: { x: number; y: number; r: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      {[0, 72, 144, 216, 288].map((a) => (
        <ellipse key={a} cx="0" cy={-r * 0.9} rx={r * 0.62} ry={r * 0.9} fill="#f6c1d3" fillOpacity="0.75" transform={`rotate(${a})`} />
      ))}
      <circle r={r * 0.38} fill="#f4c542" />
    </g>
  );
}

function Blossoms() {
  return (
    <>
      <path d="M220 18C180 26 150 40 120 66" stroke="#8a6a4f" strokeOpacity="0.5" strokeWidth="3" strokeLinecap="round" fill="none" />
      <path d="M170 34C166 48 158 58 146 64" stroke="#8a6a4f" strokeOpacity="0.45" strokeWidth="2" strokeLinecap="round" fill="none" />
      <Blossom x={190} y={24} r={11} />
      <Blossom x={146} y={52} r={9} />
      <Blossom x={124} y={74} r={7} />
      <Blossom x={170} y={86} r={5} />
    </>
  );
}

function Sun() {
  return (
    <g transform="translate(196 22)" stroke="#f4c542" strokeLinecap="round" fill="none">
      <circle r="26" fill="#f4c542" fillOpacity="0.16" strokeOpacity="0.55" strokeWidth="2" />
      {Array.from({ length: 10 }, (_, i) => i * 18 + 90).map((a) => (
        <path key={a} d="M38 0H54" strokeOpacity="0.45" strokeWidth="2" transform={`rotate(${a})`} />
      ))}
    </g>
  );
}

function Leaf({ x, y, r, turn, fill }: { x: number; y: number; r: number; turn: number; fill: string }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${turn})`}>
      <path d={`M0 ${r}C${-r * 0.9} ${r * 0.2} ${-r * 0.7} ${-r * 0.7} 0 ${-r}C${r * 0.7} ${-r * 0.7} ${r * 0.9} ${r * 0.2} 0 ${r}Z`} fill={fill} fillOpacity="0.7" />
      <path d={`M0 ${r}V${-r * 0.8}`} stroke="#12392b" strokeOpacity="0.35" strokeWidth="1.2" />
    </g>
  );
}

function Leaves() {
  return (
    <>
      <Leaf x={186} y={30} r={16} turn={24} fill="#e08a3c" />
      <Leaf x={146} y={62} r={11} turn={-38} fill="#c9662a" />
      <Leaf x={198} y={92} r={9} turn={60} fill="#f4c542" />
      <Leaf x={160} y={120} r={7} turn={-12} fill="#e08a3c" />
    </>
  );
}
