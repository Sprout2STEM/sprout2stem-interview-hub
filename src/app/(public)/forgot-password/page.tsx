import type { Metadata } from "next";
import { ResetForm } from "./reset-form";

export const metadata: Metadata = { title: "Reset your password" };

export default function ForgotPasswordPage() {
  return (
    <div className="mx-auto max-w-md px-4 py-12 sm:px-6">
      <h1 className="text-[2rem]">Reset your password</h1>
      <p className="mt-3 text-ink-2">
        Enter your email and we&apos;ll send a 6-digit code. Staff signing in for the first time can use this page to set a password.
      </p>
      <div className="mt-8">
        <ResetForm />
      </div>
    </div>
  );
}
