import { requestNow } from "@/lib/time";
import { GrowthTimeline, type TimelineStep } from "@/components/growth-timeline";
import { LinkButton } from "@/components/ui";
import { formatDate } from "@/lib/format";
import { getPublicData, openCycle } from "@/lib/public";
import { panelPromise, panelWords } from "@/lib/panel";

export const dynamic = "force-dynamic";

export default async function LandingPage() {
  const { chapter, cycles, tracks, support, invitesRequired } = await getPublicData();
  const cycle = openCycle(cycles) ?? cycles.find((c) => c.status !== "archived");
  const isOpen = !!openCycle(cycles);
  const tz = chapter.timezone;
  const cycleTracks = cycle ? tracks.filter((t) => t.cycle_id === cycle.id) : [];
  const now = requestNow();
  const stepState = (start?: Date | null, end?: Date | null): TimelineStep["state"] => {
    if (end && end.getTime() < now) return "done";
    if (start && start.getTime() <= now) return "current";
    return "upcoming";
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6 sm:py-16">
      <div className="grid gap-12 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:gap-16">
        <section aria-labelledby="hero-title">
          <p className="font-semibold text-leaf-dark">{cycle ? cycle.name : "Sprout2STEM recruitment"}</p>
          <h1 id="hero-title" className="mt-3 text-[2.4rem] leading-[1.08] sm:text-[3.1rem]">
            Help younger students grow into scientists, builders and makers.
          </h1>
          <p className="mt-5 max-w-xl text-lg text-ink-2">
            {cycle?.description ||
              "Sprout2STEM is run by students. We're looking for people who want to teach, organize and build STEM opportunities in our community."}
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            {isOpen ? (
              <LinkButton href={invitesRequired ? "/apply" : "/start"} className="px-6 text-base">
                {invitesRequired ? "I have an application password" : "Start your application"}
              </LinkButton>
            ) : (
              <p className="rounded-[var(--radius-panel)] border border-line bg-surface px-4 py-3 text-ink-2">
                Applications aren&apos;t open right now.
                {cycle?.opens_at && <> The next round opens {formatDate(cycle.opens_at, tz)}.</>}
              </p>
            )}
            <LinkButton href="/sign-in" variant="secondary">
              Continue an application
            </LinkButton>
          </div>
          {isOpen && invitesRequired && (
            <p className="mt-3 max-w-xl text-ink-2">
              To apply, ask the Sprout2STEM team for an application password for the department you want to join.
            </p>
          )}
          {isOpen && cycle?.closes_at && (
            <p className="mt-3 text-sm text-ink-3">Applications close {formatDate(cycle.closes_at, tz)}.</p>
          )}
        </section>

        {cycle && (
          <section aria-labelledby="timeline-title" className="rounded-[var(--radius-panel)] border border-line bg-surface p-6">
            <h2 id="timeline-title" className="text-lg">How this round works</h2>
            <div className="mt-5">
              <GrowthTimeline
                label="Recruitment timeline"
                steps={[
                  {
                    title: "Apply",
                    detail: <>Create an account, tell us about yourself and apply to the departments you&apos;d like to join.{cycle.closes_at && <> Closes {formatDate(cycle.closes_at, tz)}.</>}</>,
                    state: stepState(cycle.opens_at, cycle.closes_at),
                  },
                  {
                    title: "Request an interview",
                    detail: <>After you submit, tell us when you&apos;re free. We&apos;ll email you to choose a time.</>,
                    state: stepState(cycle.opens_at, cycle.interviews_end),
                  },
                  {
                    title: "Interview",
                    detail: <>About 40 minutes with {panelWords(cycle.min_interviewers)}, online or in person.</>,
                    state: stepState(cycle.interviews_start, cycle.interviews_end),
                  },
                  {
                    title: "Hear back",
                    detail: cycle.hear_back_note,
                    state: "upcoming",
                  },
                ]}
              />
            </div>
          </section>
        )}
      </div>

      {cycleTracks.length > 0 && (
        <section aria-labelledby="departments-title" className="mt-16">
          <h2 id="departments-title" className="text-2xl">Departments recruiting this round</h2>
          <ul className="mt-5 divide-y divide-line border-y border-line">
            {cycleTracks.map((t) => (
              <li key={t.id} className="grid gap-1 py-4 sm:grid-cols-[14rem_1fr] sm:gap-6">
                <p className="font-semibold">{t.department_name}</p>
                <p className="text-ink-2">{t.description || t.department_description || "Description coming soon."}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="expect-title" className="mt-16 grid gap-8 sm:grid-cols-2">
        <div>
          <h2 id="expect-title" className="text-xl">What to expect in an interview</h2>
          <ul className="mt-3 list-disc space-y-1.5 pl-5 text-ink-2">
            <li>{panelPromise(cycle?.min_interviewers)}</li>
            <li>Every applicant is asked questions from the same department kit and scored on the same rubric.</li>
            <li>Interviews are recorded only if you agree, and you&apos;re asked first.</li>
            <li>You can ask for accommodations, such as extra time or captions.</li>
          </ul>
        </div>
        <div>
          <h2 className="text-xl">Your information</h2>
          <p className="mt-3 text-ink-2">
            We collect only what we need to review your application. Interviewers&apos; notes and scores are never shown to applicants or
            shared outside the recruitment team. You can withdraw or ask us to delete your data at any time.
          </p>
          <p className="mt-2">
            <a href="/privacy">Read the privacy notice</a>
            {support && <> · Questions? {support}</>}
          </p>
        </div>
      </section>
    </div>
  );
}
