import { connection } from "next/server";
import { Alert } from "@/components/ui";
import { canShowSignInCodes, DEMO_EMAIL_DOMAIN } from "@/lib/auth/demo";
import { DEMO_ACCOUNT_PASSWORD } from "@/lib/constants";

/** Only on the hosted demonstration (or local development): how to try the invented accounts. */
export async function DemoAccountsNote() {
  await connection();
  if (!(await canShowSignInCodes(`example${DEMO_EMAIL_DOMAIN}`))) return null;
  return (
    <div className="mt-6">
      <Alert tone="warning" title="Trying the demo?">
        Invented accounts like <strong>casey{DEMO_EMAIL_DOMAIN}</strong> (applicant) or <strong>noah{DEMO_EMAIL_DOMAIN}</strong> (interviewer)
        use the password <strong>{DEMO_ACCOUNT_PASSWORD}</strong>. Their codes appear on screen because those addresses can&apos;t receive email.
        Real email addresses always get a real email.
      </Alert>
    </div>
  );
}
