import type { Metadata } from "next";
import Link from "next/link";
import { revokeCodeAction, setRequiredAction } from "./actions";
import { GenerateCodeForm } from "./generate-form";
import { ActionForm } from "@/components/action-form";
import { Alert, Badge, EmptyState, PageHeader, Panel, Table, td, th } from "@/components/ui";
import { applicantId } from "@/lib/applicant-id";
import { hasRole, requireStaff } from "@/lib/auth/viewer";
import { withStaff } from "@/lib/db/context";
import { formatDate } from "@/lib/format";
import { requestNow } from "@/lib/time";

export const metadata: Metadata = { title: "Application access" };
export const dynamic = "force-dynamic";

interface InviteRow {
  id: string; label: string | null; created_at: Date; expires_at: Date | null; lock_after_submit: boolean; revoked_at: Date | null;
  department: string; application_id: string | null; app_status: string | null; applicant_number: string | null; applicant: string | null;
}

export default async function AccessPage() {
  const viewer = await requireStaff({ roles: ["president", "coordinator", "super_admin"] });
  const canGenerate = hasRole(viewer, "president", "coordinator");
  const { cycle, departments, invites, required } = await withStaff(viewer.userId, async (tx) => {
    const [cycle] = await tx<{ id: string; name: string }[]>`
      select id, name from hub.cycles where chapter_id = hub.chapter() and status = 'open' order by opens_at desc nulls last limit 1`;
    const departments = cycle ? await tx<{ trackId: string; name: string }[]>`
      select t.id as "trackId", d.name from hub.tracks t join hub.departments d on d.id = t.department_id
      where t.cycle_id = ${cycle.id} and t.status = 'active' and d.active order by d.name` : [];
    const invites = await tx<InviteRow[]>`
      select i.id, i.label, i.created_at, i.expires_at, i.lock_after_submit, i.revoked_at, d.name as department,
             a.id as application_id, a.status as app_status, a.applicant_number::text,
             case when p.user_id is null then null else coalesce(p.preferred_name, p.first_name) || ' ' || p.last_name end as applicant
      from hub.application_invites i
      join hub.tracks t on t.id = i.track_id join hub.departments d on d.id = t.department_id
      left join hub.applications a on a.id = i.application_id
      left join hub.applicant_profiles p on p.user_id = a.applicant_user_id
      where i.chapter_id = hub.chapter() order by i.created_at desc limit 300`;
    const [r] = await tx<{ required: boolean }[]>`select hub.invites_required(hub.chapter()) as required`;
    return { cycle, departments, invites, required: !!r?.required };
  });
  const now = requestNow();

  return (
    <div>
      <PageHeader title="Application access"
        description="Give each applicant a password for one department's application. They enter it at the link below, and it opens that department's form." />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <Panel title="Generate an application password">
          {!cycle ? <Alert tone="info" title="No round is open">Open a recruitment round under Cycles and settings first.</Alert>
            : !canGenerate ? <p className="text-ink-2">The President or the coordinator can generate passwords.</p>
            : <GenerateCodeForm departments={departments} />}
        </Panel>

        <div className="space-y-6">
          <Panel title="How it works">
            <ol className="list-decimal space-y-2 pl-5 text-ink-2">
              <li>Choose the department and generate a password.</li>
              <li>Send the applicant the link and the password (use <strong>Copy message</strong>).</li>
              <li>They enter it, create their account (or sign in), and fill in that department&apos;s form.</li>
              <li>When they submit, the team gets an email and the answers appear under <Link href="/hub/responses">Application responses</Link>.</li>
            </ol>
          </Panel>
          <Panel title="Who can apply">
            <p className="text-ink-2">
              {required
                ? <>Only people with an application password. <Badge tone="leaf">On</Badge></>
                : <>Anyone can start an application, and choose their own department. <Badge tone="pollen">Open</Badge></>}
            </p>
            <div className="mt-3">
              <ActionForm action={setRequiredAction} variant="secondary" hidden={{ required: required ? "false" : "true" }}
                submitLabel={required ? "Let anyone apply without a password" : "Require an application password"} />
            </div>
          </Panel>
        </div>
      </div>

      <section aria-labelledby="codes-title" className="mt-8">
        <h2 id="codes-title" className="mb-3 text-xl">Passwords</h2>
        {invites.length === 0 ? (
          <EmptyState title="No application passwords yet">Generate one above for each applicant.</EmptyState>
        ) : (
          <Table caption="Application passwords">
            <thead>
              <tr>
                <th className={th}>For</th>
                <th className={th}>Department</th>
                <th className={th}>Status</th>
                <th className={th}>Applicant</th>
                <th className={th}>Created</th>
                <th className={th}>Works until</th>
                <th className={th}><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {invites.map((i) => {
                const s = inviteStatus(i, now);
                return (
                  <tr key={i.id}>
                    <td className={td}>{i.label ?? <span className="text-ink-3">—</span>}</td>
                    <td className={td}>{i.department}</td>
                    <td className={td}><Badge tone={s.tone}>{s.label}</Badge></td>
                    <td className={td}>
                      {i.application_id && i.applicant ? (
                        <Link href={`/hub/applicants/${i.application_id}`}>{i.applicant}<span className="block text-sm text-ink-3">{applicantId(i.applicant_number)}</span></Link>
                      ) : <span className="text-ink-3">—</span>}
                    </td>
                    <td className={td}>{formatDate(i.created_at)}</td>
                    <td className={td}>{i.expires_at ? formatDate(i.expires_at) : "Applications close"}{i.lock_after_submit ? <span className="block text-sm text-ink-3">or until submitted</span> : null}</td>
                    <td className={td}>
                      {canGenerate && !i.revoked_at && i.app_status !== "submitted" && (
                        <ActionForm action={revokeCodeAction} submitLabel="Turn off" variant="quiet" className="flex flex-col items-start gap-2" hidden={{ invite_id: i.id }} />
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </section>
    </div>
  );
}

function inviteStatus(i: InviteRow, now: number): { label: string; tone: "neutral" | "leaf" | "sky" | "pollen" | "danger" } {
  if (i.app_status === "submitted") return { label: "Submitted", tone: "leaf" };
  if (i.app_status === "withdrawn") return { label: "Withdrawn", tone: "neutral" };
  if (i.revoked_at) return { label: "Turned off", tone: "neutral" };
  if (i.expires_at && i.expires_at.getTime() <= now) return { label: "Expired", tone: "neutral" };
  if (i.app_status === "draft") return { label: "Application started", tone: "sky" };
  return { label: "Not used yet", tone: "pollen" };
}
