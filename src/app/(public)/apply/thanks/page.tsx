import type { Metadata } from "next";
import Link from "next/link";
import { Ink } from "@/components/ink";
import { ReferenceTiles } from "@/components/reference-tiles";

export const metadata: Metadata = { title: "Request sent" };

export default async function ThanksPage({ searchParams }: { searchParams: Promise<{ ref?: string }> }) {
  const { ref } = await searchParams;
  const reference = typeof ref === "string" && /^S2S-\d{4,}$/.test(ref) ? ref : null;
  return (
    <div className="card mx-3 my-6 rounded-[var(--radius-panel)] px-5 py-8 sm:mx-auto sm:my-10 sm:px-10 sm:py-10 max-w-xl">
      <h1 className="text-[1.875rem] leading-tight sm:text-[2.25rem]"><Ink>Request sent</Ink></h1>
      <p className="mt-4 text-ink-2">
        Thank you. The Sprout2STEM team has your request and will reply by email to arrange your interview.
      </p>
      {reference && (
        <p className="mt-4">
          Your reference: <ReferenceTiles value={reference} />
        </p>
      )}
      <p className="mt-8">
        <Link href="/" transitionTypes={["nav-back"]}>Back to the recruitment page</Link>
      </p>
    </div>
  );
}
