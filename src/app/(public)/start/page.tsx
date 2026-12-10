import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { AgeScreenForm } from "./age-form";
import { INVITE_COOKIE } from "@/lib/access-code";
import { getPublicData, openCycle } from "@/lib/public";

export const metadata: Metadata = { title: "Start your application" };
export const dynamic = "force-dynamic";

export default async function StartPage() {
  const { cycles, invitesRequired } = await getPublicData();
  if (!openCycle(cycles)) redirect("/");
  // While applying needs an application password, the password comes first.
  if (invitesRequired && !(await cookies()).get(INVITE_COOKIE)) redirect("/apply");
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
