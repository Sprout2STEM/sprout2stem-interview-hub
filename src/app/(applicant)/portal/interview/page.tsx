import { requestNow } from "@/lib/time";
import type { Metadata } from "next";
import Link from "next/link";
import { bookAction, cancelAction, requestInterviewAction, rescheduleAction } from "./actions";
import { SlotPicker, type SlotOption } from "./slot-picker";
import { ActionForm } from "@/components/action-form";
import { Alert, Checkbox, EmptyState, Field, KeyValue, LinkButton, Panel, Select, Textarea } from "@/components/ui";
import type { InterviewRequest } from "@/lib/applicant/portal";
import { getPortalState } from "@/lib/applicant/portal";
import { requireApplicant } from "@/lib/auth/viewer";
import { withApplicant } from "@/lib/db/context";
import { formatDateTime, formatDay, formatTime } from "@/lib/format";
import { getPublicData } from "@/lib/public";
import { panelWho, panelWords } from "@/lib/panel";

export const metadata: Metadata = { title: "Your interview" };
export const dynamic = "force-dynamic";

export default async function InterviewPage() {
  const viewer = await requireApplicant();
  const [state, pub] = await Promise.all([getPortalState(viewer.userId), getPublicData()]);
  const tz = pub.chapter.timezone;
  const { application, status, interview } = state;

  const extra = application ? await withApplicant(viewer.userId, async (tx) => {
    const slots = ["interview_invited", "interview_scheduled"].includes(status ?? "")
      ? await tx<{ slot_id: string; starts_at: Date; mode: string; location_name: string | null }[]>`select * from hub.available_slots(${application.id})` : [];
    const panel = interview ? await tx<{ display_name: string; role: string }[]>`select * from hub.applicant_panel(${interview.id})` : [];
    return { slots, panel };
  }) : { slots: [], panel: [] };
  const options: SlotOption[] = extra.slots.map((s) => ({ id: s.slot_id, day: formatDay(s.starts_at, tz), time: formatTime(s.starts_at, tz), mode: s.mode, location: s.location_name }));

  if (!application || !["interview_invited", "interview_scheduled", "interview_completed", "decision_released"].includes(status ?? "")) {
    return (
      <div className="space-y-6">
        <h1 className="text-[2rem]">Your interview</h1>
        {!application || application.status === "draft" ? (
          <EmptyState title="Finish your application first">
            Submit your application, then come back here to request an interview. <Link href="/portal/application">Go to your application</Link>
          </EmptyState>
        ) : application.status === "withdrawn" ? (
          <EmptyState title="Application withdrawn">You withdrew your application, so there&apos;s no interview to request.</EmptyState>
        ) : (
          <RequestSection request={state.request} hearBack={state.cycle?.hear_back_note} tz={tz} />
        )}
      </div>
    );
  }

  const now = requestNow();
  const roomOpen = interview && now >= interview.starts_at.getTime() - 15 * 60_000 && now <= interview.ends_at.getTime() + 30 * 60_000;
  const cutoffHours = state.cycle?.reschedule_cutoff_hours ?? 24;
  const canChange = interview && now < interview.starts_at.getTime() - cutoffHours * 3_600_000 && interview.reschedule_count < (state.cycle?.reschedule_limit ?? 2);

  return (
    <div className="space-y-8">
      <h1 className="text-[2rem]">Your interview</h1>
      {state.guardian !== "not_required" && state.guardian !== "acknowledged" && (
        <Alert tone="warning" title="Waiting for a parent or guardian">You can book now, but you can&apos;t join the interview until a parent or guardian acknowledges our email.</Alert>
      )}

      {status === "interview_invited" && (
        <section aria-labelledby="choose">
          <h2 id="choose" className="text-xl">Choose a time</h2>
          <p className="mt-1 mb-5 text-ink-2">Interviews last about 40 minutes with {panelWords(state.cycle?.min_interviewers)}. Times are shown in {tz.replace("_", " ")} time.</p>
          {options.length === 0 ? (
            <EmptyState title="No times are available right now">New times are added regularly. Check back soon, or contact the recruitment team.</EmptyState>
          ) : <SlotPicker slots={options} action={bookAction} submitLabel="Book this time" />}
        </section>
      )}

      {interview && (
        <>
          <Panel title="Details">
            <KeyValue items={[
              ["When", formatDateTime(interview.starts_at, tz)],
              ["Format", interview.mode === "online" ? "Online — the meeting link appears when you're admitted from the waiting room" : `In person — ${interview.location_name ?? "location to be confirmed"}`],
              ...(interview.location_details ? [["Directions", interview.location_details] as [string, string]] : []),
              ["Interviewers", extra.panel.map((p) => p.display_name).join(" and ") || "Assigned soon"],
            ]} />
            <div className="mt-5 flex flex-wrap gap-2">
              {interview.mode === "online" && (roomOpen
                ? <LinkButton href={`/portal/interview/room/${interview.id}`}>Join the waiting room</LinkButton>
                : <p className="text-ink-2">The waiting room opens 15 minutes before your interview.</p>)}
              {interview.mode === "online" && <LinkButton href="/portal/interview/check" variant="secondary">Test my camera and microphone</LinkButton>}
            </div>
          </Panel>

          <Panel title="What to expect">
            <ul className="list-disc space-y-1.5 pl-5 text-ink-2">
              <li>{panelWho(state.cycle?.min_interviewers)} will ask everyone in your department the same core questions, then a question about your department.</li>
              <li>There are no trick questions. Specific examples from school, clubs, jobs or home all count.</li>
              <li>You&apos;ll have time to ask your own questions at the end.</li>
              <li>The interview is recorded only if you agree. You&apos;re asked in the waiting room, and you can interview either way.</li>
              <li>Need captions? Chrome, Windows, macOS and iPhone have free built-in live captions that work on your device.</li>
            </ul>
          </Panel>

          {canChange ? (
            <Panel title="Change or cancel" description={`You can make changes up to ${cutoffHours} hours before your interview.`}>
              {options.length > 0 && (
                <details className="mb-5">
                  <summary className="cursor-pointer font-semibold">Choose a different time</summary>
                  <div className="mt-4"><SlotPicker slots={options} action={rescheduleAction} submitLabel="Move my interview" hidden={{ interview_id: interview.id }} /></div>
                </details>
              )}
              <details>
                <summary className="cursor-pointer font-semibold text-danger">Cancel my interview</summary>
                <div className="mt-4">
                  <ActionForm action={cancelAction} submitLabel="Cancel interview" variant="danger" hidden={{ interview_id: interview.id }}>
                    <Checkbox name="confirm" label="I understand my interview will be cancelled." />
                  </ActionForm>
                </div>
              </details>
            </Panel>
          ) : (
            <p className="text-ink-2">Need to change your interview? Contact the recruitment team{pub.support ? <> at {pub.support}</> : ""}.</p>
          )}
        </>
      )}

      {status === "interview_completed" && <Alert tone="info" title="Thanks for interviewing">Everyone hears back at the same time. We&apos;ll email you when your decision is ready.</Alert>}
    </div>
  );
}

const FORMAT_LABEL = { online: "Online (Google Meet)", in_person: "In person", either: "Either is fine" } as const;

function RequestSection({ request, hearBack, tz }: { request: InterviewRequest | null; hearBack?: string; tz: string }) {
  if (request?.status === "declined") {
    return (
      <Alert tone="info" title="About your interview request">
        We aren&apos;t able to offer you an interview this round.{request.decision_note && <> A note from the team: {request.decision_note}</>}
      </Alert>
    );
  }
  return (
    <div className="space-y-6">
      {request && (
        <Alert tone="success" title={`Interview request sent ${formatDateTime(request.created_at, tz)}`}>
          The recruitment team will review your application and email you when you can choose a time. {hearBack}
        </Alert>
      )}
      <Panel title={request ? "Change your request" : "Request an interview"}
        description={request ? "You can update your availability until the team answers." : "Your application is submitted. Tell us when you're free and we'll get back to you."}>
        <ActionForm action={requestInterviewAction} submitLabel={request ? "Update my request" : "Send interview request"}>
          <Field label="When are you available?" htmlFor="preferred_times" hint="For example: weekday evenings after 5 PM, or Saturday mornings.">
            <Textarea id="preferred_times" name="preferred_times" required maxLength={1000} className="min-h-24" defaultValue={request?.preferred_times} />
          </Field>
          <Field label="How would you like to interview?" htmlFor="format">
            <Select id="format" name="format" defaultValue={request?.format ?? "either"} className="max-w-xs">
              {Object.entries(FORMAT_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </Select>
          </Field>
          <Field label="Anything else we should know?" htmlFor="notes" optional hint="For example: accommodations, or a time you definitely can't do.">
            <Textarea id="notes" name="notes" maxLength={1000} className="min-h-20" defaultValue={request?.notes ?? ""} />
          </Field>
        </ActionForm>
      </Panel>
    </div>
  );
}
