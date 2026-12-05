import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AgeScreenForm } from "./age-form";
import { getPublicData, openCycle } from "@/lib/public";

export const metadata: Metadata = { title: "Start your application" };
export const dynamic = "force-dynamic";

export default async function StartPage() {
  const { cycles } = await getPublicData();
  if (!openCycle(cycles)) redirect("/");
  return (
    <div className="mx-auto max-w-xl px-4 py-12 sm:px-6">
      <h1 className="text-[2rem]">Before you start</h1>
      <p className="mt-3 text-ink-2">
        We ask your age group so we can follow the right steps for younger applicants. We don&apos;t ask for your date of birth.
      </p>
      <div className="mt-8">
        <AgeScreenForm />
      </div>
    </div>
  );
}
