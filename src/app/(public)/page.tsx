import { requestNow } from "@/lib/time";
import { GrowthTimeline, type TimelineStep } from "@/components/growth-timeline";
import { LinkButton } from "@/components/ui";
import { formatDate } from "@/lib/format";
import { getPublicData, openCycle } from "@/lib/public";
import { panelPromise, panelWords } from "@/lib/panel";

export const dynamic = "force-dynamic";

function Check() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" className="mt-[0.2em] size-5 shrink-0">
      <circle cx="10" cy="10" r="10" fill="var(--color-leaf-tint)" />
      <path d="M6 10.4l2.6 2.6L14 7.6" stroke="var(--color-leaf)" strokeWidth="1.9" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export default async function LandingPage() {
  const { chapter, cycles, tracks, support } = await getPublicData();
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
    <div>
      <section aria-labelledby="hero-title" className="border-b border-line bg-surface">
        <div className="mx-auto grid max-w-5xl gap-10 px-4 py-12 sm:px-6 sm:py-16 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:items-start lg:gap-14">
          <div>
            <p className="eyebrow">{cycle ? cycle.name : "Sprout2STEM recruitment"}</p>
            <h1 id="hero-title" className="mt-4 text-[2.25rem] leading-[1.12] sm:text-[2.75rem]">
              Help younger students grow into scientists, builders and makers.
            </h1>
            <p className="mt-5 max-w-xl text-lg text-ink-2">
              {cycle?.description ||
                "Sprout2STEM is run by students. We're looking for people who want to teach, organize and build STEM opportunities in our community."}
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              {isOpen ? (
                <LinkButton href="/apply" className="px-6 text-base">
                  Request an interview
                </LinkButton>
              ) : (
                <p className="rounded-[var(--radius-panel)] border border-line bg-paper px-4 py-3 text-ink-2">
                  Interview requests aren&apos;t open right now.
                  {cycle?.opens_at && <> The next round opens {formatDate(cycle.opens_at, tz)}.</>}
                </p>
              )}
            </div>
            {isOpen && <p className="mt-4 max-w-xl text-ink-2">No account needed: fill in one form, then pick your interview time.</p>}
            {isOpen && cycle?.closes_at && <p className="mt-1 text-sm text-ink-3">Requests close {formatDate(cycle.closes_at, tz)}.</p>}
          </div>

          {cycle && (
            <section aria-labelledby="timeline-title" className="rounded-[var(--radius-panel)] border border-line bg-paper p-6 sm:p-7">
              <h2 id="timeline-title" className="text-[1.15rem]">How this round works</h2>
              <div className="mt-5">
                <GrowthTimeline
                  label="Recruitment timeline"
                  steps={[
                    {
                      title: "Request an interview",
                      detail: <>Fill in one form: about you, the department you&apos;d like to join, its questions, and when you&apos;re free.{cycle.closes_at && <> Closes {formatDate(cycle.closes_at, tz)}.</>}</>,
                      state: stepState(cycle.opens_at, cycle.closes_at),
                    },
                    {
                      title: "Pick your time",
                      detail: <>Right after you send your request, choose an interview time that suits you.</>,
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
      </section>

      <div className="mx-auto max-w-5xl px-4 pt-14 sm:px-6 sm:pt-16">
        {cycleTracks.length > 0 && (
          <section aria-labelledby="departments-title">
            <h2 id="departments-title" className="text-[1.5rem]">Departments recruiting this round</h2>
            <ul className="mt-6 grid gap-4 sm:grid-cols-2">
              {cycleTracks.map((t) => (
                <li key={t.id} className="card rounded-[var(--radius-panel)] p-5">
                  <h3 className="text-[1.05rem]">{t.department_name}</h3>
                  <p className="mt-1.5 text-ink-2">{t.description || t.department_description || "Description coming soon."}</p>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section aria-labelledby="expect-title" className="card mt-14 grid gap-8 rounded-[var(--radius-panel)] p-6 sm:grid-cols-2 sm:gap-0 sm:p-0">
          <div className="sm:border-r sm:border-line sm:p-8">
            <h2 id="expect-title" className="text-[1.25rem]">What to expect in an interview</h2>
            <ul className="mt-4 space-y-3 text-ink-2">
              {[
                panelPromise(cycle?.min_interviewers),
                "Every applicant is asked questions from the same department kit and scored on the same rubric.",
                "Interviews are recorded only if you agree, and you're asked first.",
                "You can ask for accommodations, such as extra time or captions.",
              ].map((line) => (
                <li key={line} className="flex gap-3">
                  <Check />
                  <span>{line}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="sm:p-8">
            <h2 className="text-[1.25rem]">Your information</h2>
            <p className="mt-4 text-ink-2">
              We collect only what we need to arrange your interview. Your request is seen only by the recruitment team. You can ask us to
              delete it at any time.
            </p>
            <p className="mt-3">
              <a href="/privacy">Read the privacy notice</a>
              {support && <> · Questions? {support}</>}
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
