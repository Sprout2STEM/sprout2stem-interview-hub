import Link from "next/link";

/** The Sprout2STEM mark: a sprout on a lime-to-green tile, as on sprout2stem.onrender.com. It tips a little when you point at the wordmark. */
export function SproutMark({ className = "size-8" }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center rounded-[9px] bg-[linear-gradient(145deg,#c8f542,#2fd870)] shadow-[0_0_0_1.5px_rgba(255,255,255,0.25),0_6px_20px_rgba(47,216,112,0.45)] transition-transform duration-300 group-hover/brand:-rotate-6 group-hover/brand:scale-105 ${className}`}
    >
      <svg viewBox="0 0 24 24" fill="none" className="size-5">
        <path d="M12 21V12" stroke="#052e16" strokeWidth="2.2" strokeLinecap="round" />
        <path d="M12 13.5C12 8.8 8.6 6.2 3.8 6.2c0 4.6 3 7.5 8.2 7.3z" fill="#052e16" />
        <path d="M12 11.5c0-4.2 2.9-6.9 8.2-6.9 0 4.6-3.2 7.2-8.2 6.9z" fill="#052e16" />
      </svg>
    </span>
  );
}

export function Wordmark({ href = "/", sub = "Interview Hub" }: { href?: string; sub?: string }) {
  return (
    <Link href={href} className="group/brand flex min-h-11 items-center gap-2.5 text-ink no-underline">
      <SproutMark />
      <span className="leading-tight">
        <span className="block font-display text-[1.05rem] font-bold tracking-[-0.02em] text-white [font-variation-settings:'SOFT'_100,'WONK'_1]">Sprout2STEM</span>{" "}
        <span className="mt-px block font-mono text-[0.66rem] font-medium tracking-[0.1em] text-ink-3 uppercase">{sub}</span>
        <span className="sr-only">, home</span>
      </span>
    </Link>
  );
}
