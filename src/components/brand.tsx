import Link from "next/link";

/** Original sprout mark: a stem with two leaves, drawn to sit on the baseline of the wordmark. */
export function SproutMark({ className = "size-7" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={className}>
      <path d="M16 29V14" stroke="var(--color-leaf-dark)" strokeWidth="2.4" strokeLinecap="round" fill="none" />
      <path d="M16 17C16 10.5 11.5 7 5 7c0 6.5 4.5 10 11 10Z" fill="var(--color-leaf)" />
      <path d="M16 14c0-5.5 4-9 10-9 0 5.5-4 9-10 9Z" fill="var(--color-leaf-dark)" />
    </svg>
  );
}

export function Wordmark({ href = "/", sub = "Interview Hub" }: { href?: string; sub?: string }) {
  return (
    <Link href={href} className="flex items-center gap-2.5 text-ink no-underline">
      <SproutMark />
      <span className="leading-tight">
        <span className="block font-bold tracking-tight">Sprout2STEM</span>{" "}
        <span className="block text-[0.8rem] text-ink-3">{sub}</span>
        <span className="sr-only">, home</span>
      </span>
    </Link>
  );
}
