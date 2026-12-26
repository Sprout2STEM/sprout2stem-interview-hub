import type { Metadata } from "next";
import Link from "next/link";
import { ReferenceTiles } from "@/components/reference-tiles";

export const metadata: Metadata = { title: "Request sent" };

export default async function ThanksPage({ searchParams }: { searchParams: Promise<{ ref?: string }> }) {
  const { ref } = await searchParams;
  const reference = typeof ref === "string" && /^S2S-\d{4,}$/.test(ref) ? ref : null;
  return (
    <div className="card mx-3 my-6 px-5 py-8 sm:mx-auto sm:my-10 sm:px-10 sm:py-10 max-w-xl">
      <h1 data-moment="celebrate" className="text-[1.875rem] leading-tight sm:text-[2.25rem]">Request sent</h1>
      <p className="mt-4 text-ink-2">
        Thank you. The Sprout2STEM team has your request and will reply by email to arrange your interview.
      </p>
      {reference && (
        <p className="mt-4">
          Your reference: <ReferenceTiles value={reference} />
        </p>
      )}
      <p className="mt-8">
        <Link href="/">Back to the home page</Link>
      </p>
    </div>
  );
}
