import type { Metadata } from "next";
import QRCode from "qrcode";
import { beginTotpSetup } from "../actions";
import { ConfirmTotpForm } from "./confirm-form";
import { SubmitButton } from "@/components/submit-button";
import { PageHeader } from "@/components/ui";
import { otpauthUri } from "@/lib/auth/totp";
import { requireStaff } from "@/lib/auth/viewer";
import { decryptField } from "@/lib/crypto";
import { authSql } from "@/lib/db/context";

export const metadata: Metadata = { title: "Set up two-step sign-in" };
export const dynamic = "force-dynamic";

export default async function TotpSetupPage() {
  const viewer = await requireStaff({ allowSetup: true });
  const [factor] = await authSql()<{ secret_enc: string; confirmed_at: Date | null }[]>`select secret_enc, confirmed_at from hub_auth.totp_factors where user_id = ${viewer.userId}`;
  const pending = factor && !factor.confirmed_at ? decryptField(factor.secret_enc) : null;
  const uri = pending ? otpauthUri(pending, viewer.email) : null;
  const svg = uri ? await QRCode.toString(uri, { type: "svg", margin: 1, color: { dark: "#17251f", light: "#ffffff" } }) : null;

  return (
    <div className="max-w-2xl">
      <PageHeader title="Set up two-step sign-in"
        description="Leadership roles can see confidential recruitment records, so they sign in with an authenticator app as well as an email code." />
      {!pending ? (
        <div className="space-y-4">
          {factor?.confirmed_at && <p className="text-ink-2">You already have an authenticator set up. Starting again replaces it.</p>}
          <p className="text-ink-2">You&apos;ll need a free authenticator app on your phone, such as Google Authenticator, Microsoft Authenticator or 2FAS.</p>
          <form action={beginTotpSetup}><SubmitButton>Start setup</SubmitButton></form>
        </div>
      ) : (
        <ol className="space-y-8">
          <li>
            <h2 className="text-lg">1. Scan this code with your authenticator app</h2>
            <div className="mt-3 w-48 rounded-[var(--radius-panel)] border border-line bg-white p-2" role="img" aria-label="QR code for your authenticator app"
              dangerouslySetInnerHTML={{ __html: svg! }} />
            <p className="mt-3 text-sm text-ink-3">Can&apos;t scan? Enter this key instead:</p>
            <p className="mt-1 break-all font-semibold tracking-wider">{pending.replace(/(.{4})/g, "$1 ").trim()}</p>
          </li>
          <li>
            <h2 className="text-lg">2. Enter the 6-digit code it shows</h2>
            <div className="mt-3"><ConfirmTotpForm /></div>
          </li>
        </ol>
      )}
    </div>
  );
}
