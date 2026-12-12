/**
 * A small flower that grows once (stem draws, leaves unfurl, the bloom opens) when it carries the
 * `bloom-once` class: after booking, and after a decision is sent. Still with reduced motion.
 */
export function Bloom({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 48" aria-hidden="true" focusable="false" className={`bloom-once shrink-0 ${className}`}>
      <path d="M20 46 C20 38 19 30 20 20" pathLength={1} stroke="#2f8f4e" strokeWidth="2.4" strokeLinecap="round" fill="none" className="plant-stem" />
      <path d="M20 36 C16 35 11 32 9 27 C13 27 18 30 20 36Z" fill="#6cc287" className="plant-leaf left" />
      <path d="M20 31 C24 30 29 27 31 22 C27 22 22 25 20 31Z" fill="#8fd3a5" className="plant-leaf right" />
      <g className="plant-leaf bloom">
        {[0, 60, 120, 180, 240, 300].map((a) => (
          <circle key={a} cx={20 + 6.5 * Math.cos((a * Math.PI) / 180)} cy={14 + 6.5 * Math.sin((a * Math.PI) / 180)} r="5.2" fill="#f4c542" />
        ))}
        <circle cx="20" cy="14" r="4" fill="#c78f17" />
      </g>
    </svg>
  );
}
