import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SignUpForm } from "./sign-up-form";
import { AGE_COOKIE } from "@/lib/constants";

export const metadata: Metadata = { title: "Create your account" };

export default async function SignUpPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  // The age screen comes first (applicants under 13 can't apply, and nothing is saved for them).
  if (!(await cookies()).get(AGE_COOKIE)) redirect("/start");
  const sp = await searchParams;
  return (
    <div className="mx-auto max-w-md px-4 py-12 sm:px-6">
      <h1 className="text-[2rem]">Create your account</h1>
      <p className="mt-3 text-ink-2">Choose a password. We&apos;ll email you a 6-digit code to check your email address.</p>
      <div className="mt-8">
        <SignUpForm next={sp.next ?? "/portal/welcome"} />
      </div>
    </div>
  );
}
