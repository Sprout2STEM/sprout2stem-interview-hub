import type { Metadata } from "next";
import Link from "next/link";
import { ApplyForm } from "./apply-form";
import { ACCESS_PROBLEMS } from "./messages";
import { Alert } from "@/components/ui";
import { getPublicData, openCycle } from "@/lib/public";

export const metadata: Metadata = { title: "Enter your application password" };
export const dynamic = "force-dynamic";

export default async function ApplyPage({ searchParams }: { searchParams: Promise<{ problem?: string }> }) {
  const sp = await searchParams;
  const { cycles, support } = await getPublicData();
  const open = openCycle(cycles);
  return (
    <div className="mx-auto max-w-md px-4 py-12 sm:px-6">
      <h1 className="text-[2rem]">Enter your application password</h1>
      <p className="mt-3 text-ink-2">
        The Sprout2STEM team gives each applicant a password for the department they&apos;re applying to. It opens that department&apos;s application.
      </p>
      <div className="mt-8 space-y-5">
        {sp.problem && ACCESS_PROBLEMS[sp.problem] && <Alert tone="danger">{ACCESS_PROBLEMS[sp.problem]}</Alert>}
        {open ? <ApplyForm /> : <Alert tone="info" title="Applications aren't open right now." />}
        <p className="text-sm text-ink-3">
          Don&apos;t have a password? Ask the Sprout2STEM team{support ? <> at <a href={`mailto:${support}`}>{support}</a></> : null}.
          {" "}Already applied? <Link href="/sign-in">Sign in</Link>.
        </p>
      </div>
    </div>
  );
}
