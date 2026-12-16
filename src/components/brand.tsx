import Link from "next/link";

/** The Sprout2STEM mark: a mint sprout on a pine tile. */
export function SproutMark({ className = "size-9" }: { className?: string }) {
  return (
    <span aria-hidden="true" className={`inline-flex shrink-0 items-center justify-center rounded-[11px] border border-white/20 bg-white/[0.04] ${className}`}>
      <svg viewBox="0 0 24 24" fill="none" className="sprout-lean size-[22px]">
        <path d="M12 21V12" stroke="#c9e6d3" strokeWidth="2" strokeLinecap="round" />
        <path d="M12 13.5C12 8.8 8.6 6.2 3.8 6.2c0 4.6 3 7.5 8.2 7.3z" fill="#7fcf96" />
        <path d="M12 11.5c0-4.2 2.9-6.9 8.2-6.9 0 4.6-3.2 7.2-8.2 6.9z" fill="#f0b64a" />
      </svg>
    </span>
  );
}

export function Wordmark({ href = "/", sub = "Interview Hub" }: { href?: string; sub?: string }) {
  return (
    <Link href={href} transitionTypes={["nav-back"]} className="flex min-h-11 items-center gap-3 text-ink no-underline">
      <SproutMark />
      <span className="leading-none">
        <span className="block font-serif text-[1.45rem] font-medium tracking-[0.005em] text-ink">Sprout2STEM</span>{" "}
        <span className="mt-0.5 block text-[0.85rem] font-medium text-ink-3">{sub}</span>
        <span className="sr-only">, home</span>
      </span>
    </Link>
  );
}
