import { Fragment } from "react";
import { requestNow } from "@/lib/time";
import { GrowthTimeline, type TimelineStep } from "@/components/growth-timeline";
import { LinkButton } from "@/components/ui";
import { formatDate } from "@/lib/format";
import { getPublicData, openCycle } from "@/lib/public";
import { panelPromise, panelWords } from "@/lib/panel";

export const dynamic = "force-dynamic";

// Each word settles in turn (.hero-word in globals.css); a lime line grows under "grow".
const HEADLINE = "Help younger students grow into scientists, builders and makers.".split(" ");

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
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6 sm:py-16">
      <div className="grid gap-12 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:items-start lg:gap-14">
        <section aria-labelledby="hero-title" className="lg:pt-6">
          <p className="eyebrow">{cycle ? cycle.name : "Sprout2STEM recruitment"}</p>
          <h1 id="hero-title" className="mt-6 font-display text-[2.6rem] leading-[1.06] sm:text-[3.3rem]">
            {HEADLINE.map((word, i) => (
              <Fragment key={i}>
                <span className="hero-word display-title">
                  {word}
                  {word === "grow" && <span className="hero-underline" aria-hidden="true" />}
                </span>
                {i < HEADLINE.length - 1 && " "}
              </Fragment>
            ))}
          </h1>
          <p className="rise mt-6 max-w-xl text-lg text-ink-2">
            {cycle?.description ||
              "Sprout2STEM is run by students. We're looking for people who want to teach, organize and build STEM opportunities in our community."}
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            {isOpen ? (
              <LinkButton href="/apply" className="px-7 text-base">
                Request an interview
              </LinkButton>
            ) : (
              <p className="glass rounded-[var(--radius-panel)] px-4 py-3 text-ink-2">
                Interview requests aren&apos;t open right now.
                {cycle?.opens_at && <> The next round opens {formatDate(cycle.opens_at, tz)}.</>}
              </p>
            )}
          </div>
          {isOpen && <p className="mt-4 max-w-xl text-ink-2">No account needed: fill in one form, then pick your interview time.</p>}
          {isOpen && cycle?.closes_at && (
            <p className="mt-2 font-mono text-[0.8rem] tracking-[0.04em] text-ink-3">Requests close {formatDate(cycle.closes_at, tz)}.</p>
          )}
        </section>

        {cycle && (
          <section aria-labelledby="timeline-title" className="glass spot rise rounded-[var(--radius-panel)] p-6 sm:p-7">
            <h2 id="timeline-title" className="display-title text-[1.5rem]">How this round works</h2>
            <div className="mt-6">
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

      {cycleTracks.length > 0 && (
        <section aria-labelledby="departments-title" className="mt-20">
          <h2 id="departments-title" className="display-title text-[1.9rem] sm:text-[2.2rem]">Departments recruiting this round</h2>
          <ul className="mt-6 grid gap-4 sm:grid-cols-2">
            {cycleTracks.map((t) => (
              <li key={t.id} className="glass spot rise rounded-[var(--radius-panel)] p-5">
                <h3 className="font-display text-[1.15rem] text-white">{t.department_name}</h3>
                <p className="mt-1.5 text-ink-2">{t.description || t.department_description || "Description coming soon."}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="expect-title" className="glass rise mt-20 grid gap-8 rounded-[var(--radius-panel)] p-6 sm:grid-cols-2 sm:gap-0 sm:p-0">
        <div className="sm:border-r sm:border-white/[0.08] sm:p-8">
          <h2 id="expect-title" className="display-title text-[1.5rem]">What to expect in an interview</h2>
          <ul className="mt-4 space-y-2.5 text-ink-2">
            {[
              panelPromise(cycle?.min_interviewers),
              "Every applicant is asked questions from the same department kit and scored on the same rubric.",
              "Interviews are recorded only if you agree, and you're asked first.",
              "You can ask for accommodations, such as extra time or captions.",
            ].map((line) => (
              <li key={line} className="flex gap-3">
                <span aria-hidden="true" className="mt-[0.6em] size-1.5 shrink-0 rounded-full bg-sprout shadow-[0_0_8px_rgba(47,216,112,0.8)]" />
                <span>{line}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="sm:p-8">
          <h2 className="display-title text-[1.5rem]">Your information</h2>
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
  );
}
