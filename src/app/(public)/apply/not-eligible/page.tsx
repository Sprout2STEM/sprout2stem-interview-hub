import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Thanks for your interest" };

export default function NotEligiblePage() {
  return (
    <div className="mx-auto max-w-xl px-4 py-12 sm:px-6">
      <h1 className="text-[2rem]">Thanks for your interest in Sprout2STEM</h1>
      <p className="mt-4 text-ink-2">
        You need to be 13 or older to request an interview through the Interview Hub. We haven&apos;t saved anything you entered.
      </p>
      <p className="mt-3 text-ink-2">
        If you&apos;d like to take part in Sprout2STEM activities, ask a parent, guardian or teacher to contact us through our main website.
      </p>
      <p className="mt-8">
        <Link href="/">Back to the recruitment page</Link>
      </p>
    </div>
  );
}
