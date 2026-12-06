import type { Metadata } from "next";
import { LinkButton, PageHeader, Panel, KeyValue, Badge } from "@/components/ui";
import { getViewer, requiresMfa, roleLabel, requireStaff } from "@/lib/auth/viewer";
import { config } from "@/lib/config";
import { formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "My security" };

export default async function SecurityPage() {
  await requireStaff({ allowSetup: true });
  const v = (await getViewer())!;
  return (
    <div className="max-w-2xl space-y-6">
      <PageHeader title="My security" />
      <Panel title="Your account">
        <KeyValue items={[
          ["Email", v.email],
          ["Roles", v.staff!.roles.map((r) => roleLabel(r.role)).join(", ") || "None"],
          ["Two-step sign-in", config().STAFF_TWO_STEP === "off" ? <Badge>Off for this site (password and emailed code only)</Badge>
            : v.totpEnrolled ? <Badge tone="leaf">On</Badge> : requiresMfa(v) ? <Badge tone="danger">Required — not set up</Badge> : <Badge>Optional</Badge>],
          ["This session", v.session.mfaVerifiedAt ? `Verified ${formatDateTime(v.session.mfaVerifiedAt)}` : "Email code only"],
        ]} />
        <div className="mt-4">
          <LinkButton href="/hub/security/setup" variant="secondary">{v.totpEnrolled ? "Replace authenticator" : "Set up authenticator"}</LinkButton>
        </div>
      </Panel>
    </div>
  );
}
