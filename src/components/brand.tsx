import Link from "next/link";
import { CloverTile } from "./sea/shapes";

/** The Sprout2STEM mark: the main website's clover. */
export function SproutMark({ className = "size-10" }: { className?: string }) {
  return <CloverTile className={className} />;
}

export function Wordmark({ href = "/", sub = "Interview Hub" }: { href?: string; sub?: string }) {
  return (
    <Link href={href} className="flex min-h-11 items-center gap-2.5 no-underline sm:gap-3">
      <span data-spin className="inline-flex"><SproutMark /></span>
      <span className="leading-none">
        <span className="block font-pixel text-[1.2rem] font-semibold sm:text-[1.4rem]">Sprout2STEM</span>{" "}
        <span className="mt-0.5 block text-[0.95rem] font-bold">{sub}</span>
        <span className="sr-only">, home</span>
      </span>
    </Link>
  );
}
