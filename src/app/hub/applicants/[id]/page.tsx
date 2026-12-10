import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { addReviewAction, declareConflictAction, setStageAction } from "./actions";
import { ActionForm } from "@/components/action-form";
import { ApplicationAnswers } from "@/components/application-answers";
import { StageBadge } from "@/components/stage-badge";
import { Alert, Badge, Field, KeyValue, PageHeader, Panel, Select, Textarea } from "@/components/ui";
import { hasRole, requireStaff } from "@/lib/auth/viewer";
import { decryptField } from "@/lib/crypto";
import { withStaff } from "@/lib/db/context";
import { formatDateTime } from "@/lib/format";
import { getApplicantDetail, STAGE_LABEL } from "@/lib/staff/applicants";
import { applicantId, INTERVIEW_STATUS_TONE, interviewStatus } from "@/lib/applicant-id";

export const metadata: Metadata = { title: "Applicant" };
export const dynamic = "force-dynamic";

export default async function ApplicantDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await requireStaff();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const data = await withStaff(viewer.userId, async (tx) => {
    const d = await getApplicantDetail(tx, id);
    if (!d) return null;
    const [acc] = await tx<{ detail_enc: string }[]>`select detail_enc from hub.applicant_accommodations where applicant_user_id = ${d.app.applicant_user_id}`;
    const [g] = await tx<{ name_enc: string; email_enc: string }[]>`select name_enc, email_enc from hub.guardian_contacts where applicant_user_id = ${d.app.applicant_user_id}`;
    await tx`select hub.audit('applicant.viewed', 'application', ${id})`;
    return { ...d, accommodationDetail: decryptField(acc?.detail_enc), guardianContact: g ? { name: decryptField(g.name_enc), email: decryptField(g.email_enc) } : null };
  });
  if (!data) notFound();
  const { app, profile, choices, answers, interviews, reviews, transitions } = data;
  const canManage = hasRole(viewer, "president", "coordinator") || (hasRole(viewer, "department_lead") && choices.some((c) => viewer.staff.roles.some((r) => r.role === "department_lead" && r.departmentId === c.department_id)));
  const reviewTracks = choices.filter((c) => hasRole(viewer, "president") || viewer.staff.roles.some((r) => r.role === "department_lead" && r.departmentId === c.department_id));
  const name = `${profile.preferred_name || profile.first_name} ${profile.last_name}`;

  return (
    <div>
      <PageHeader title={name} back={{ href: "/hub/applicants", label: "Applicants" }}
        description={<span className="flex flex-wrap items-center gap-2">
          <span className="font-semibold">{applicantId(app.applicant_number)}</span> · {app.cycle_name} <StageBadge stage={app.stage} />
          {(() => { const s = interviewStatus(interviews.find((i) => i.status !== "cancelled")?.status, app.decision); return <Badge tone={INTERVIEW_STATUS_TONE[s]}>{s}</Badge>; })()}
          {app.status !== "submitted" && <Badge>{app.status}</Badge>}
        </span>} />

      {data.iDeclaredConflict && <div className="mb-5"><Alert tone="warning" title="You declared a conflict of interest">You can see the application but not its evaluations or deliberation.</Alert></div>}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="space-y-6">
          <Panel title="Application">
            <ApplicationAnswers answers={answers} />
          </Panel>

          <Panel title="Interviews">
            {interviews.length === 0 ? <p className="text-ink-3">No interviews yet.</p> : (
              <ul className="divide-y divide-line">
                {interviews.map((i) => (
                  <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                    <div>
                      <Link href={`/hub/interviews/${i.id}`} className="font-semibold">{formatDateTime(i.starts_at)}</Link>
                      <p className="text-sm text-ink-3">{i.department} · {i.mode === "online" ? "Online" : "In person"} · {i.panel.join(", ")}</p>
                    </div>
                    <Badge tone={i.status === "completed" ? "leaf" : i.status === "cancelled" ? "neutral" : "sky"}>{i.status.replace("_", " ")}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          {(reviews.length > 0 || reviewTracks.length > 0) && (
            <Panel title="Screening reviews" description="Visible to the reviewer, department leads for these departments, and the President.">
              {reviews.length === 0 ? <p className="text-ink-3">No reviews yet.</p> : (
                <ul className="space-y-3">
                  {reviews.map((r) => (
                    <li key={r.id} className="rounded-[var(--radius-control)] border border-line p-3">
                      <p className="font-semibold">{r.reviewer} · {r.department} <Badge tone={r.recommendation === "advance" ? "leaf" : r.recommendation === "decline" ? "danger" : "pollen"}>{r.recommendation}</Badge></p>
                      <p className="mt-1 text-ink-2">{r.note}</p>
                    </li>
                  ))}
                </ul>
              )}
              {reviewTracks.length > 0 && app.status === "submitted" && !data.iDeclaredConflict && (
                <div className="mt-5 border-t border-line pt-4">
                  <ActionForm action={addReviewAction} submitLabel="Save review" hidden={{ application_id: app.id }}>
                    <Field label="Department" htmlFor="track_id">
                      <Select id="track_id" name="track_id">{reviewTracks.map((c) => <option key={c.track_id} value={c.track_id}>{c.department}</option>)}</Select>
                    </Field>
                    <fieldset>
                      <legend className="font-semibold">Recommendation</legend>
                      <div className="mt-2 flex flex-wrap gap-4">
                        {[["advance", "Invite to interview"], ["hold", "Hold"], ["decline", "Don't progress"]].map(([v, l]) => (
                          <label key={v} className="flex items-center gap-2"><input type="radio" name="recommendation" value={v} className="size-5 accent-[var(--color-leaf)]" />{l}</label>
                        ))}
                      </div>
                    </fieldset>
                    <Field label="Why?" htmlFor="note" hint="Cite specific parts of the application.">
                      <Textarea id="note" name="note" className="min-h-24" maxLength={2000} />
                    </Field>
                  </ActionForm>
                </div>
              )}
            </Panel>
          )}
        </div>

        <div className="space-y-6">
          <Panel title="Applicant">
            <KeyValue items={[
              ["Email", profile.contact_email],
              ["Age group", profile.age_group === "13_17" ? "13 to 17" : "18 or older"],
              ["School", profile.school ?? "—"],
              ["Grade", profile.grade_level ?? "—"],
              ["Pronouns", profile.pronouns ?? "—"],
              ["Departments", choices.map((c) => `${c.rank ? c.rank + ". " : ""}${c.department}`).join(", ")],
              ["Accommodations", profile.accommodation_requested ? (profile.accommodation_summary ?? "Requested") : "None requested"],
              ...(data.accommodationDetail ? [["Accommodation details", data.accommodationDetail] as [string, string]] : []),
              ...(profile.age_group === "13_17" ? [["Guardian", data.guardian === "acknowledged" ? <Badge key="g" tone="leaf">Acknowledged</Badge> : <Badge key="g" tone="pollen">Waiting</Badge>] as [string, React.ReactNode]] : []),
              ...(data.guardianContact ? [["Guardian contact", `${data.guardianContact.name} (${data.guardianContact.email})`] as [string, string]] : []),
            ]} />
          </Panel>

          {canManage && app.status === "submitted" && app.stage !== "decided" && (
            <Panel title="Move to a stage">
              <ActionForm action={setStageAction} submitLabel="Update stage" hidden={{ application_id: app.id }}>
                <Field label="Stage" htmlFor="stage" hint="Moving to Interview emails the applicant an invitation to book.">
                  <Select id="stage" name="stage" defaultValue={app.stage}>
                    {(["new", "screening", "screened_out", "interview", "deliberation"] as const).map((s) => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}
                  </Select>
                </Field>
                <Field label="Reason" htmlFor="reason" optional>
                  <Textarea id="reason" name="reason" className="min-h-16" maxLength={500} />
                </Field>
              </ActionForm>
            </Panel>
          )}

          {!data.iDeclaredConflict && (
            <Panel title="Conflict of interest" description="Declare one if you know this applicant personally. You'll be removed from their evaluation.">
              <ActionForm action={declareConflictAction} submitLabel="Declare conflict" variant="secondary" hidden={{ application_id: app.id }}>
                <Field label="How do you know them?" htmlFor="category">
                  <Select id="category" name="category" defaultValue="">
                    <option value="" disabled>Choose…</option>
                    <option value="family">Family member</option>
                    <option value="close_friend">Close friend</option>
                    <option value="other">Other reason</option>
                  </Select>
                </Field>
              </ActionForm>
            </Panel>
          )}

          {transitions.length > 0 && (
            <Panel title="History">
              <ul className="space-y-2 text-sm">
                {transitions.map((t, i) => (
                  <li key={i}><span className="text-ink-3">{formatDateTime(t.created_at)}</span><br />{STAGE_LABEL[t.from_stage as keyof typeof STAGE_LABEL] ?? t.from_stage} → {STAGE_LABEL[t.to_stage as keyof typeof STAGE_LABEL] ?? t.to_stage}{t.reason && <> — {t.reason}</>}</li>
                ))}
              </ul>
            </Panel>
          )}
        </div>
      </div>
    </div>
  );
}
