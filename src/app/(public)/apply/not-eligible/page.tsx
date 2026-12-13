import type { Metadata } from "next";
import Link from "next/link";
import { Ink } from "@/components/ink";

export const metadata: Metadata = { title: "Thanks for your interest" };

export default function NotEligiblePage() {
  return (
    <div className="card mx-3 my-6 rounded-[var(--radius-panel)] px-5 py-8 sm:mx-auto sm:my-10 sm:px-10 sm:py-10 max-w-xl">
      <h1 className="text-[1.875rem] leading-tight sm:text-[2.25rem]"><Ink>Thanks for your interest in Sprout2STEM</Ink></h1>
      <p className="mt-4 text-ink-2">
        You need to be 13 or older to request an interview through the Interview Hub. We haven&apos;t saved anything you entered.
      </p>
      <p className="mt-3 text-ink-2">
        If you&apos;d like to take part in Sprout2STEM activities, ask a parent, guardian or teacher to contact us through our main website.
      </p>
      <p className="mt-8">
        <Link href="/" transitionTypes={["nav-back"]}>Back to the recruitment page</Link>
      </p>
    </div>
  );
}
