import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Request sent" };

export default async function ThanksPage({ searchParams }: { searchParams: Promise<{ ref?: string }> }) {
  const { ref } = await searchParams;
  const reference = typeof ref === "string" && /^S2S-\d{4,}$/.test(ref) ? ref : null;
  return (
    <div className="mx-auto max-w-xl px-4 py-12 sm:px-6">
      <h1 className="text-[2rem]">Request sent</h1>
      <p className="mt-4 text-ink-2">
        Thank you. The Sprout2STEM team has your request and will reply by email to arrange your interview.
      </p>
      {reference && (
        <p className="mt-4">
          Your reference: <strong className="font-mono">{reference}</strong>
        </p>
      )}
      <p className="mt-8">
        <Link href="/">Back to the recruitment page</Link>
      </p>
    </div>
  );
}
