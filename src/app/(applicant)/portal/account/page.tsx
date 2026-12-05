import type { Metadata } from "next";
import Link from "next/link";
import { withdrawApplicationAction } from "../actions";
import { ResendGuardianButton } from "../resend-guardian";
import { DeletionForm } from "./deletion-form";
import { ActionForm } from "@/components/action-form";
import { Badge, Field, Input, KeyValue, Panel, Textarea } from "@/components/ui";
import { getPortalState } from "@/lib/applicant/portal";
import { requireApplicant } from "@/lib/auth/viewer";
import { formatDate } from "@/lib/format";

export const metadata: Metadata = { title: "Account" };
export const dynamic = "force-dynamic";

export default async function AccountPage() {
  const viewer = await requireApplicant();
  const s = await getPortalState(viewer.userId);
  const p = s.profile;
  return (
    <div className="space-y-6">
      <h1 className="text-[2rem]">Account</h1>
      <Panel title="Your profile">
        <KeyValue items={[
          ["Name", `${p.first_name} ${p.last_name}${p.preferred_name ? ` (${p.preferred_name})` : ""}`],
          ["Email", p.contact_email],
          ["Age group", p.age_group === "13_17" ? "13 to 17" : "18 or older"],
          ["School", p.school ?? "—"],
          ["Accommodations", p.accommodation_requested ? p.accommodation_summary ?? "Requested" : "None requested"],
          ["Privacy notice", <span key="pn">Version {p.privacy_notice_version} accepted {formatDate(p.privacy_accepted_at)} · <Link href="/privacy">Read it</Link></span>],
        ]} />
        <p className="mt-4 text-sm text-ink-3">To correct your profile, contact the recruitment team.</p>
      </Panel>

      {p.age_group === "13_17" && (
        <Panel title="Parent or guardian">
          <p className="mb-3">Status: {s.guardian === "acknowledged" ? <Badge tone="leaf">Acknowledged</Badge> : <Badge tone="pollen">Waiting</Badge>}</p>
          {s.guardian !== "acknowledged" && <ResendGuardianButton />}
        </Panel>
      )}

      {s.application && s.application.status !== "withdrawn" && (
        <Panel title="Withdraw your application" description="This cancels any interview and stops your application. It can't be undone online.">
          <ActionForm action={withdrawApplicationAction} submitLabel="Withdraw application" variant="danger" hidden={{ application_id: s.application.id }}>
            <Field label="Reason" htmlFor="reason" optional><Textarea id="reason" name="reason" className="min-h-16" maxLength={1000} /></Field>
            <Field label='Type "withdraw" to confirm' htmlFor="confirm"><Input id="confirm" name="confirm" autoComplete="off" className="max-w-48" /></Field>
          </ActionForm>
        </Panel>
      )}

      <Panel title="Delete your data" description="We'll delete your profile, application, interview records and evaluations. This withdraws any active application.">
        {s.deletionPending ? <p>Your deletion request has been received and will be completed within 30 days.</p> : <DeletionForm />}
      </Panel>
    </div>
  );
}
