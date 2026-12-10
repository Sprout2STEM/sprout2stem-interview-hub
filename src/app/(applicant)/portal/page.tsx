import { requestNow } from "@/lib/time";
import type { Metadata } from "next";
import Link from "next/link";
import { startApplication } from "./actions";
import { ResendGuardianButton } from "./resend-guardian";
import { GrowthTimeline, type TimelineStep } from "@/components/growth-timeline";
import { SubmitButton } from "@/components/submit-button";
import { Alert, LinkButton } from "@/components/ui";
import { displayName } from "@/lib/applicant/data";
import { getPortalState } from "@/lib/applicant/portal";
import { requireApplicant } from "@/lib/auth/viewer";
import { formatDate, formatDateTime } from "@/lib/format";
import { getPublicData, openCycle } from "@/lib/public";
import { panelWords } from "@/lib/panel";

export const metadata: Metadata = { title: "Your portal" };
export const dynamic = "force-dynamic";

export default async function PortalHome({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const viewer = await requireApplicant();
  const sp = await searchParams;
  const [state, pub] = await Promise.all([getPortalState(viewer.userId), getPublicData()]);
  const tz = pub.chapter.timezone;
  const open = openCycle(pub.cycles);
  const { application, status, interview, decision } = state;

  const steps: TimelineStep[] = [
    { title: "Profile", detail: "Set up", state: "done" },
    {
      title: "Application",
      detail:
        !application ? "Not started" :
        application.status === "draft" ? "In progress — saved automatically" :
        application.status === "withdrawn" ? "Withdrawn" :
        <>Submitted {formatDate(application.submitted_at, tz)}</>,
      state: !application ? "current" : application.status === "draft" ? "current" : application.status === "withdrawn" ? "stopped" : "done",
    },
    {
      title: "Interview request",
      detail:
        status !== "under_review" ? (state.request?.status === "approved" ? "Approved" : undefined) :
        !state.request ? "Request an interview when you're ready" :
        state.request.status === "declined" ? "Not offered this round" :
        <>Sent {formatDate(state.request.created_at, tz)}. We&apos;ll email you when you can choose a time.</>,
      state:
        status === "under_review" ? (state.request?.status === "declined" ? "stopped" : "current") :
        ["interview_invited", "interview_scheduled", "interview_completed", "decision_released"].includes(status ?? "") ? "done" : "upcoming",
    },
    {
      title: "Interview",
      detail:
        status === "interview_invited" ? "Choose a time" :
        interview ? formatDateTime(interview.starts_at, tz) :
        status === "interview_completed" ? "Completed" : undefined,
      state: status === "interview_invited" || status === "interview_scheduled" ? "current" : status === "interview_completed" || (status === "decision_released" && state.pastInterviews > 0) ? "done" : "upcoming",
    },
    {
      title: "Decision",
      detail: status === "decision_released" ? "Ready to view" : state.cycle?.hear_back_note,
      state: status === "decision_released" ? "done" : "upcoming",
    },
  ];

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-[2rem]">Hi, {displayName(state.profile)}</h1>
        {state.cycle && <p className="mt-1 text-ink-2">{state.cycle.name}</p>}
      </div>

      {sp.withdrawn && <Alert tone="info" title="Your application was withdrawn.">You can still sign in to see your messages.</Alert>}
      {state.deletionPending && <Alert tone="info" title="Deletion request received">We&apos;ll delete your data within 30 days and email you when it&apos;s done.</Alert>}

      {state.guardian === "pending" || state.guardian === "not_requested" ? (
        <Alert tone="warning" title="Waiting for a parent or guardian">
          <p>We emailed your parent or guardian. They need to acknowledge how interviews work before you can join an interview.</p>
          <div className="mt-2"><ResendGuardianButton /></div>
        </Alert>
      ) : null}

      <section aria-labelledby="next-title" className="rounded-[var(--radius-panel)] border border-leaf/40 bg-surface p-5 sm:p-6">
        <h2 id="next-title" className="text-sm font-semibold text-leaf-dark">Your next step</h2>
        <NextStep state={state} openCycleExists={!!open} invitesRequired={pub.invitesRequired} tz={tz} />
      </section>

      <section aria-labelledby="progress-title">
        <h2 id="progress-title" className="mb-4 text-lg">Your progress</h2>
        <GrowthTimeline label="Application progress" steps={steps} />
      </section>

      {state.unread > 0 && (
        <p>
          <Link href="/portal/notifications">You have {state.unread} unread {state.unread === 1 ? "message" : "messages"}</Link>
        </p>
      )}
      {decision && null}
    </div>
  );
}

/** The interview room is open from 15 minutes before the start until 30 minutes after the end. */
function roomOpenNow(iv: { starts_at: Date; ends_at: Date }): boolean {
  const now = requestNow();
  return now >= iv.starts_at.getTime() - 15 * 60_000 && now <= iv.ends_at.getTime() + 30 * 60_000;
}

function NextStep({ state, openCycleExists, invitesRequired, tz }: { state: Awaited<ReturnType<typeof getPortalState>>; openCycleExists: boolean; invitesRequired: boolean; tz: string }) {
  const { application, status, interview } = state;
  if (!application) {
    if (!openCycleExists) return <p className="mt-2 text-ink-2">Applications aren&apos;t open right now. We&apos;ll be glad to see your application next round.</p>;
    if (invitesRequired) {
      return (
        <div className="mt-2 space-y-3">
          <p className="text-lg font-semibold">Start your application</p>
          <p className="text-ink-2">Enter the application password the Sprout2STEM team gave you. It opens your department&apos;s application.</p>
          <LinkButton href="/apply">Enter my application password</LinkButton>
        </div>
      );
    }
    return (
      <div className="mt-2 space-y-3">
        <p className="text-lg font-semibold">Start your application</p>
        <p className="text-ink-2">Choose your departments and answer a few questions. Your answers save as you type.</p>
        <form action={startApplication}><SubmitButton>Start application</SubmitButton></form>
      </div>
    );
  }
  switch (status) {
    case "draft":
      return (
        <div className="mt-2 space-y-3">
          <p className="text-lg font-semibold">Finish your application</p>
          {state.cycle?.closes_at && <p className="text-ink-2">Submit by {formatDateTime(state.cycle.closes_at, tz)}.</p>}
          <LinkButton href="/portal/application">Continue</LinkButton>
        </div>
      );
    case "under_review":
      if (!state.request) {
        return (
          <div className="mt-2 space-y-3">
            <p className="text-lg font-semibold">Request an interview</p>
            <p className="text-ink-2">Your application is submitted. Tell us when you&apos;re free and the recruitment team will get back to you.</p>
            <LinkButton href="/portal/interview">Request an interview</LinkButton>
          </div>
        );
      }
      if (state.request.status === "declined") {
        return <p className="mt-2 text-ink-2">We aren&apos;t able to offer you an interview this round. Thank you for applying, and we hope you&apos;ll apply again.</p>;
      }
      return (
        <div className="mt-2 space-y-2">
          <p className="text-lg font-semibold">Interview request sent</p>
          <p className="text-ink-2">The recruitment team is reviewing your application. We&apos;ll email you when you can choose an interview time. {state.cycle?.hear_back_note}</p>
          {state.cycle?.closes_at && new Date(state.cycle.closes_at).getTime() > requestNow() && (
            <p className="text-ink-2">You can still <Link href="/portal/application">edit your answers</Link> until {formatDate(state.cycle.closes_at, tz)}.</p>
          )}
        </div>
      );
    case "interview_invited":
      return (
        <div className="mt-2 space-y-3">
          <p className="text-lg font-semibold">Choose your interview time</p>
          <p className="text-ink-2">Pick a time that works for you. You&apos;ll meet {panelWords(state.cycle?.min_interviewers)} for about 40 minutes.</p>
          <LinkButton href="/portal/interview">Choose a time</LinkButton>
        </div>
      );
    case "interview_scheduled":
      return (
        <div className="mt-2 space-y-3">
          <p className="text-lg font-semibold">Your interview is {interview ? formatDateTime(interview.starts_at, tz) : "booked"}</p>
          <p className="text-ink-2">
            {interview?.mode === "online" ? "It's online. Test your camera and microphone before the day." : `In person${interview?.location_name ? ` at ${interview.location_name}` : ""}.`}
          </p>
          <div className="flex flex-wrap gap-2">
            {interview?.mode === "online" && roomOpenNow(interview) && <LinkButton href={`/portal/interview/room/${interview.id}`}>Join your interview now</LinkButton>}
            <LinkButton href="/portal/interview" variant={interview?.mode === "online" && roomOpenNow(interview) ? "secondary" : "primary"}>Interview details</LinkButton>
            {interview?.mode === "online" && <LinkButton href="/portal/interview/check" variant="secondary">Test my device</LinkButton>}
          </div>
        </div>
      );
    case "interview_completed":
      return (
        <div className="mt-2 space-y-2">
          <p className="text-lg font-semibold">Thanks for interviewing</p>
          <p className="text-ink-2">{state.cycle?.hear_back_note ?? "We'll email you when your decision is ready."}</p>
        </div>
      );
    case "decision_released":
      return (
        <div className="mt-2 space-y-3">
          <p className="text-lg font-semibold">Your decision is ready</p>
          <LinkButton href="/portal/decision">View decision</LinkButton>
        </div>
      );
    case "withdrawn":
      return <p className="mt-2 text-ink-2">You withdrew your application. Thank you for your interest in Sprout2STEM.</p>;
    default:
      return null;
  }
}
