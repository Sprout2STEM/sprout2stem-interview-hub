import type { Metadata } from "next";
import { SignInForm } from "./sign-in-form";
import { DemoAccountsNote } from "../demo-note";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ next?: string; reset?: string }> }) {
  const sp = await searchParams;
  return (
    <div className="mx-auto max-w-md px-4 py-12 sm:px-6">
      <h1 className="text-[2rem]">Sign in</h1>
      <p className="mt-3 text-ink-2">Enter your email and password. We&apos;ll then email you a 6-digit verification code.</p>
      <DemoAccountsNote />
      <div className="mt-8">
        <SignInForm next={sp.next ?? ""} notice={sp.reset ? "Your password was changed. Sign in with your new password." : undefined} />
      </div>
    </div>
  );
}
