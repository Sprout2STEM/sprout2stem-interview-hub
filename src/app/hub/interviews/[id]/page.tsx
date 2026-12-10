import { requestNow } from "@/lib/time";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { amendScoreAction, attendanceAction, cancelInterviewAction, overrideAdmissionAction, setMeetingLinkAction, startScorecard } from "../actions";
import { NotesEditor } from "./notes-editor";
import { ApplicationAnswers } from "@/components/application-answers";
import { applicantId } from "@/lib/applicant-id";
import { applicationAnswers } from "@/lib/staff/applicants";
import { RoomPanel } from "./room-panel";
import { ScorecardEditor } from "./scorecard-editor";
import { ActionForm } from "@/components/action-form";
import { SubmitButton } from "@/components/submit-button";
import { Alert, Badge, Field, Input, KeyValue, PageHeader, Panel, Select, Textarea } from "@/components/ui";
import { hasRole, requireStaff } from "@/lib/auth/viewer";
import { decryptField } from "@/lib/crypto";
import { withStaff } from "@/lib/db/context";
import { formatDateTime } from "@/lib/format";
import { disagreements, interviewDetail, RECOMMENDATION_LABEL, splitRecommendation, type Scorecard } from "@/lib/staff/interviews";

export const metadata: Metadata = { title: "Interview" };
export const dynamic = "force-dynamic";

export default async function InterviewPage({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await requireStaff();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const d = await withStaff(viewer.userId, async (tx) => {
    const detail = await interviewDetail(tx, id);
    if (!detail) return null;
    // The applicant's answers, to read alongside the call: the shared questions and this department's section.
    const answers = await applicationAnswers(tx, [detail.iv.application_id], detail.iv.department_id);
    const [who] = await tx<{ applicant_number: string | null; grade_level: string | null; contact_email: string }[]>`
      select a.applicant_number::text, p.grade_level, p.contact_email from hub.applications a
      join hub.applicant_profiles p on p.user_id = a.applicant_user_id where a.id = ${detail.iv.application_id}`;
    return { ...detail, answers, who };
  });
  if (!d) notFound();
  const { iv, assigned, panel, kit, criteria, scorecards, mine, notes } = d;
  const now = requestNow();
  const canJoin = now >= iv.starts_at.getTime() - 15 * 60_000 && now <= iv.ends_at.getTime() + 30 * 60_000 && ["scheduled", "in_progress"].includes(iv.status);
  const isLead = panel.some((p) => p.staff_member_id === d.myStaffId && p.role === "lead");
  const meetingUrl = decryptField(iv.meeting_url_enc);
  const others = scorecards.filter((s) => s.staff_member_id !== d.myStaffId && s.status === "submitted");
  const myPrivate = notes.find((n) => n.author_staff_id === d.myStaffId && n.visibility === "private");
  const myPanel = notes.find((n) => n.author_staff_id === d.myStaffId && n.visibility === "panel");
  const otherPanelNotes = notes.filter((n) => n.author_staff_id !== d.myStaffId && n.visibility === "panel");
  const flags = disagreements(scorecards, criteria);

  return (
    <div>
      <PageHeader
        title={iv.applicant}
        back={{ href: "/hub/interviews", label: "My interviews" }}
        description={
          <span className="flex flex-wrap items-center gap-2">
            {formatDateTime(iv.starts_at)} · {iv.department} · {iv.mode === "online" ? "Online" : `In person${iv.location ? ` — ${iv.location}` : ""}`}
            <Badge tone={iv.status === "completed" ? "leaf" : iv.status === "cancelled" ? "neutral" : "sky"}>{iv.status.replace("_", " ")}</Badge>
          </span>
        }
        actions={<Link href={`/hub/applicants/${iv.application_id}`} className="font-semibold">View application</Link>}
      />
      {!assigned && <div className="mb-5"><Alert tone="info">You&apos;re viewing this interview as leadership. Only assigned interviewers can score it.</Alert></div>}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_21rem]">
        <div className="space-y-6">
          <details open className="rounded-[var(--radius-panel)] border border-line bg-surface">
            <summary className="cursor-pointer px-5 py-4 sm:px-6">
              <span className="text-lg font-semibold">Application</span>
              <span className="ml-2 text-sm text-ink-3">
                {applicantId(d.who?.applicant_number)}{d.who?.grade_level ? ` · ${d.who.grade_level}` : ""}{d.who?.contact_email ? ` · ${d.who.contact_email}` : ""}
              </span>
            </summary>
            <div className="max-h-[36rem] overflow-y-auto border-t border-line px-5 py-4 sm:px-6" tabIndex={0} aria-label="Application answers">
              <ApplicationAnswers answers={d.answers} />
            </div>
          </details>

          <Panel title="Interview kit" description={`${kit.reduce((n, k) => n + k.minutes, 0)} minutes · ask every question in order`}>
            {kit.length === 0 ? <p className="text-ink-3">No kit is attached to this track yet.</p> : (
              <ol className="space-y-4">
                {kit.map((k) => (
                  <li key={k.position} className="grid grid-cols-[2rem_1fr] gap-2">
                    <span className="font-bold text-leaf-dark">{k.position}</span>
                    <div>
                      <p className="font-semibold">{k.prompt}</p>
                      <p className="text-sm text-ink-3">{k.competency ?? "General"} · about {k.minutes} min</p>
                      {k.guidance && <p className="mt-1 text-ink-2">{k.guidance}</p>}
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </Panel>

          {assigned && (
            <Panel title="Your scorecard" description="Score independently. You'll see your panel's scorecards after you submit yours.">
              {!mine ? (
                <form action={async () => { "use server"; await startScorecard(id); }}>
                  <SubmitButton>Start scorecard</SubmitButton>
                </form>
              ) : mine.status === "draft" ? (
                <ScorecardEditor scorecardId={mine.id} interviewId={id} criteria={criteria} initialScores={mine.scores}
                  initialRecommendation={mine.recommendation} initialSummary={mine.summary} />
              ) : (
                <div className="space-y-5">
                  <SubmittedCard card={mine} criteria={criteria} />
                  <details className="rounded-[var(--radius-control)] border border-line p-3">
                    <summary className="cursor-pointer font-semibold">Correct a score (recorded as an amendment)</summary>
                    <div className="mt-3">
                      <ActionForm action={amendScoreAction} submitLabel="Record amendment" variant="secondary" hidden={{ scorecard_id: mine.id, interview_id: id }}>
                        <Field label="Criterion" htmlFor="criterion_id">
                          <Select id="criterion_id" name="criterion_id">{criteria.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
                        </Field>
                        <Field label="Corrected score (1–4)" htmlFor="score"><Input id="score" name="score" type="number" min={1} max={4} required className="max-w-24" /></Field>
                        <Field label="Evidence" htmlFor="evidence"><Textarea id="evidence" name="evidence" className="min-h-20" /></Field>
                        <Field label="Why are you correcting it?" htmlFor="reason"><Input id="reason" name="reason" /></Field>
                      </ActionForm>
                    </div>
                  </details>
                </div>
              )}
            </Panel>
          )}

          {others.length > 0 && (
            <Panel title="Panel scorecards" description="Submitted scorecards from the rest of the panel.">
              {(flags.length > 0 || splitRecommendation(scorecards)) && (
                <div className="mb-4"><Alert tone="warning" title="Panelists disagree">
                  {flags.map((f) => `${f.criterion} (scores differ by ${f.spread})`).join(", ")}{flags.length > 0 && splitRecommendation(scorecards) ? "; " : ""}{splitRecommendation(scorecards) ? "recommendations are split" : ""}. Discuss this in deliberation.
                </Alert></div>
              )}
              <div className="space-y-6">{others.map((c) => <SubmittedCard key={c.id} card={c} criteria={criteria} showAuthor />)}</div>
            </Panel>
          )}

          {assigned && (
            <Panel title="Notes">
              <div className="space-y-5">
                <NotesEditor interviewId={id} visibility="private" initial={myPrivate?.body ?? ""} label="Private notes" hint="Only you can see these. Deleted after decisions are released (provisional policy)." />
                <NotesEditor interviewId={id} visibility="panel" initial={myPanel?.body ?? ""} label="Notes for the panel" hint="Other panelists see these after they submit their own scorecard." />
                {otherPanelNotes.map((n) => (
                  <div key={n.id} className="rounded-[var(--radius-control)] bg-sunken p-3">
                    <p className="text-sm font-semibold">{n.author}</p>
                    <p className="whitespace-pre-wrap text-ink-2">{n.body || "—"}</p>
                  </div>
                ))}
              </div>
            </Panel>
          )}
        </div>

        <div className="space-y-6">
          {assigned && iv.mode === "online" && (
            <Panel title="Waiting room" description={`At least ${iv.min_interviewers} assigned interviewer${iv.min_interviewers === 1 ? "" : "s"} must be present before admitting the applicant.`}>
              {!meetingUrl && <div className="mb-3"><Alert tone="info">The interview runs in the Hub&apos;s own video call. A Google Meet link below is optional, as a backup.</Alert></div>}
              <RoomPanel interviewId={id} canJoin={canJoin} meetingUrl={meetingUrl} isOnline applicantName={iv.applicant} />
            </Panel>
          )}

          {assigned && iv.mode === "in_person" && (
            <Panel title="Check-in" description="Record that both interviewers are present, then check the applicant in.">
              <div className="space-y-3">
                <ActionForm action={attendanceAction} submitLabel="I'm here" variant="secondary" className="flex items-center gap-2" hidden={{ interview_id: id, subject: "interviewer", event: "checked_in" }} />
                <ActionForm action={attendanceAction} submitLabel="Check in applicant" className="flex items-center gap-2" hidden={{ interview_id: id, subject: "applicant", event: "checked_in" }} />
                <ActionForm action={attendanceAction} submitLabel="Mark no-show" variant="quiet" className="flex items-center gap-2" hidden={{ interview_id: id, subject: "applicant", event: "no_show" }} />
              </div>
            </Panel>
          )}

          <Panel title="Panel">
            <ul className="space-y-1">
              {panel.map((p) => <li key={p.staff_member_id}>{p.name} <span className="text-sm text-ink-3">{p.role === "lead" ? "Lead" : "Panelist"}</span></li>)}
            </ul>
          </Panel>

          <Panel title="About the applicant">
            <KeyValue items={[
              ["Age group", iv.age_group === "13_17" ? "13 to 17" : "18 or older"],
              ["Accommodations", iv.accommodation_summary ?? "None requested"],
              ...(iv.age_group === "13_17" ? [["Guardian", d.guardian === "acknowledged" ? "Acknowledged" : "Not yet acknowledged — the applicant can't join until they do"] as [string, string]] : []),
            ]} />
          </Panel>

          {iv.mode === "online" && (isLead || hasRole(viewer, "president", "coordinator")) && ["scheduled", "in_progress"].includes(iv.status) && (
            <Panel title="Google Meet link" description="Create the meeting from your own Google account so you can admit the applicant there.">
              <ActionForm action={setMeetingLinkAction} submitLabel="Save link" variant="secondary" hidden={{ interview_id: id }}>
                <Field label="Meeting link" htmlFor="url"><Input id="url" name="url" type="url" placeholder="https://meet.google.com/abc-defg-hij" defaultValue={meetingUrl ?? ""} /></Field>
              </ActionForm>
            </Panel>
          )}

          {hasRole(viewer, "super_admin", "president", "coordinator") && iv.mode === "online" && ["scheduled", "in_progress"].includes(iv.status) && (
            <Panel title="Override the two-interviewer rule" description="Only for genuine emergencies. The reason is logged and the President is notified.">
              <ActionForm action={overrideAdmissionAction} submitLabel="Admit with override" variant="danger" hidden={{ interview_id: id }}>
                <Field label="Reason" htmlFor="override-reason"><Textarea id="override-reason" name="reason" className="min-h-20" /></Field>
              </ActionForm>
            </Panel>
          )}

          {(isLead || hasRole(viewer, "president", "coordinator", "department_lead")) && ["scheduled", "in_progress"].includes(iv.status) && (
            <Panel title="Cancel interview">
              <ActionForm action={cancelInterviewAction} submitLabel="Cancel interview" variant="danger" hidden={{ interview_id: id }}>
                <Field label="Reason (sent to the applicant)" htmlFor="cancel-reason"><Input id="cancel-reason" name="reason" /></Field>
              </ActionForm>
            </Panel>
          )}

          {d.attendance.length > 0 && (
            <Panel title="Attendance">
              <ul className="space-y-1 text-sm">
                {d.attendance.map((a, i) => <li key={i}><span className="text-ink-3">{formatDateTime(a.created_at)}</span> — {a.subject} {a.event.replace("_", " ")}</li>)}
              </ul>
            </Panel>
          )}
        </div>
      </div>
    </div>
  );
}

function SubmittedCard({ card, criteria, showAuthor }: { card: Scorecard; criteria: { id: string; name: string }[]; showAuthor?: boolean }) {
  return (
    <div>
      <p className="font-semibold">
        {showAuthor ? card.author : "Submitted"} · <Badge tone={card.recommendation?.endsWith("yes") ? "leaf" : "neutral"}>{RECOMMENDATION_LABEL[card.recommendation ?? ""] ?? "—"}</Badge>
        {card.submitted_at && <>{" "}<span className="ml-1 text-sm font-normal text-ink-3">{formatDateTime(card.submitted_at)}</span></>}
      </p>
      <dl className="mt-2 space-y-2">
        {criteria.map((c) => {
          const s = card.scores.find((x) => x.criterion_id === c.id);
          return (
            <div key={c.id} className="grid grid-cols-[8rem_2rem_1fr] gap-2">
              <dt className="text-ink-2">{c.name}</dt>
              <dd className="font-bold">{s?.score ?? "—"}</dd>
              <dd className="text-ink-2">{s?.evidence}</dd>
            </div>
          );
        })}
      </dl>
      {card.summary && <p className="mt-2 whitespace-pre-wrap text-ink-2">{card.summary}</p>}
    </div>
  );
}
