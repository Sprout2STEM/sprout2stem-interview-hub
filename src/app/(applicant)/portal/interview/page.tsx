import { requestNow } from "@/lib/time";
import type { Metadata } from "next";
import { bookAction, cancelAction, rescheduleAction } from "./actions";
import { SlotPicker, type SlotOption } from "./slot-picker";
import { ActionForm } from "@/components/action-form";
import { Alert, Checkbox, EmptyState, KeyValue, LinkButton, Panel } from "@/components/ui";
import { getPortalState } from "@/lib/applicant/portal";
import { requireApplicant } from "@/lib/auth/viewer";
import { withApplicant } from "@/lib/db/context";
import { formatDateTime, formatDay, formatTime } from "@/lib/format";
import { getPublicData } from "@/lib/public";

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
      <div>
        <h1 className="mb-6 text-[2rem]">Your interview</h1>
        <EmptyState title="No interview yet">We&apos;ll email you if you&apos;re invited to interview. You&apos;ll choose a time here.</EmptyState>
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
          <p className="mt-1 mb-5 text-ink-2">Interviews last about 40 minutes with two student interviewers. Times are shown in {tz.replace("_", " ")} time.</p>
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
              <li>Two interviewers will ask everyone in your department the same core questions, then a question about your department.</li>
              <li>There are no trick questions. Specific examples from school, clubs, jobs or home all count.</li>
              <li>You&apos;ll have time to ask your own questions at the end.</li>
              <li>The interview is not recorded.</li>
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
