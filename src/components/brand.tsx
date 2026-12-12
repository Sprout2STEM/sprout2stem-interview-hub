import Link from "next/link";

/** The Sprout2STEM mark: a white sprout on a green tile. */
export function SproutMark({ className = "size-8" }: { className?: string }) {
  return (
    <span aria-hidden="true" className={`inline-flex shrink-0 items-center justify-center rounded-lg bg-leaf ${className}`}>
      <svg viewBox="0 0 24 24" fill="none" className="size-5">
        <path d="M12 21V12" stroke="#ffffff" strokeWidth="2.2" strokeLinecap="round" />
        <path d="M12 13.5C12 8.8 8.6 6.2 3.8 6.2c0 4.6 3 7.5 8.2 7.3z" fill="#ffffff" />
        <path d="M12 11.5c0-4.2 2.9-6.9 8.2-6.9 0 4.6-3.2 7.2-8.2 6.9z" fill="#ffffff" />
      </svg>
    </span>
  );
}

export function Wordmark({ href = "/", sub = "Interview Hub" }: { href?: string; sub?: string }) {
  return (
    <Link href={href} className="flex min-h-11 items-center gap-2.5 text-ink no-underline">
      <SproutMark />
      <span className="leading-tight">
        <span className="block text-[1.02rem] font-semibold tracking-[-0.01em] text-ink">Sprout2STEM</span>{" "}
        <span className="block text-[0.68rem] font-semibold tracking-[0.08em] text-ink-3 uppercase">{sub}</span>
        <span className="sr-only">, home</span>
      </span>
    </Link>
  );
}
