import type { Metadata } from "next";
import { SignInForm } from "./sign-in-form";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ next?: string; new?: string }> }) {
  const sp = await searchParams;
  return (
    <div className="mx-auto max-w-md px-4 py-12 sm:px-6">
      <h1 className="text-[2rem]">{sp.new ? "Create your account" : "Sign in"}</h1>
      <p className="mt-3 text-ink-2">
        Enter your email and we&apos;ll send you a 6-digit code. There&apos;s no password to remember.
      </p>
      <div className="mt-8">
        <SignInForm next={sp.next ?? ""} />
      </div>
    </div>
  );
}
