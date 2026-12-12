import { requestNow } from "@/lib/time";
import { GrowthPlate, type GrowthStep } from "@/components/growth-plate";
import { Ink } from "@/components/ink";
import { SeasonDecor } from "@/components/season-decor";
import { season } from "@/lib/season";
import { LinkButton } from "@/components/ui";
import { formatDate } from "@/lib/format";
import { getPublicData, openCycle } from "@/lib/public";
import { panelPromise, panelWords } from "@/lib/panel";

export const dynamic = "force-dynamic";

/** A different leaf for each department, like specimens pressed in a field journal. */
const SPECIMENS = [
  <path key="0" d="M12 22C7 16 7 8 12 2c5 6 5 14 0 20z" />,
  <path key="1" d="M12 21C4 15 3 8 7 5c2.5-1.5 4.5-.5 5 1.5.5-2 2.5-3 5-1.5 4 3 3 10-5 16z" />,
  <g key="2"><circle cx="12" cy="7.5" r="4.2" /><circle cx="7.6" cy="14" r="4.2" /><circle cx="16.4" cy="14" r="4.2" /></g>,
  <path key="3" d="M12 22c-6-4-8-10-6-15 3 1 5 3 6 6 1-3 3-5 6-6 2 5 0 11-6 15z" />,
];

function Specimen({ index }: { index: number }) {
  return (
    <span aria-hidden="true" className="specimen inline-flex size-12 shrink-0 items-center justify-center rounded-full bg-leaf-tint">
      <svg viewBox="0 0 24 24" className="size-7" fill="var(--color-leaf)">
        {SPECIMENS[index % SPECIMENS.length]}
        <path d="M12 22V9" stroke="var(--color-leaf-tint)" strokeWidth="1.2" strokeLinecap="round" />
      </svg>
    </span>
  );
}

function Check() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" className="mt-[0.25em] size-5 shrink-0">
      <circle cx="10" cy="10" r="10" fill="var(--color-leaf-tint)" />
      <path d="M6 10.4l2.6 2.6L14 7.6" stroke="var(--color-leaf)" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Seedling() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5 shrink-0" fill="none">
      <path d="M12 21V12" stroke="#c9e6d3" strokeWidth="2" strokeLinecap="round" />
      <path d="M12 13.5C12 8.8 8.6 6.2 3.8 6.2c0 4.6 3 7.5 8.2 7.3z" fill="#6cc287" />
      <path d="M12 11.5c0-4.2 2.9-6.9 8.2-6.9 0 4.6-3.2 7.2-8.2 6.9z" fill="#c9e6d3" />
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
  const stepState = (start?: Date | null, end?: Date | null): GrowthStep["state"] => {
    if (end && end.getTime() < now) return "done";
    if (start && start.getTime() <= now) return "current";
    return "upcoming";
  };

  return (
    <div className="mx-auto max-w-6xl px-3 pt-4 sm:px-6 sm:pt-8">
      <section aria-labelledby="hero-title" className="on-pine relative overflow-hidden rounded-[28px] bg-pine text-white shadow-[0_30px_60px_-40px_rgba(18,57,43,0.8)]">
        <div aria-hidden="true" className="pine-grid absolute inset-0" />
        <SeasonDecor season={season(new Date(now), tz)} />
        {/* A few seeds drift up once as the panel opens (globals.css, .seeds). */}
        <div aria-hidden="true" className="seeds pointer-events-none absolute inset-0 overflow-hidden">
          {Array.from({ length: 6 }, (_, i) => (
            <span key={i} className="seed">
              <svg viewBox="0 0 16 24" className="h-6 w-4">
                <path d="M8 23V9" stroke="#c9e6d3" strokeOpacity="0.8" strokeWidth="1" />
                <g stroke="#e8f5ec" strokeOpacity="0.85" strokeWidth="0.9" strokeLinecap="round">
                  <path d="M8 9L2 3M8 9L5 1.5M8 9V1M8 9L11 1.5M8 9L14 3" />
                </g>
                <ellipse cx="8" cy="22" rx="1.4" ry="2" fill="#d8b25a" />
              </svg>
            </span>
          ))}
        </div>
        <div className="relative px-6 pt-10 pb-9 sm:px-10 sm:pt-14 lg:px-14 lg:pb-12">
          <p className="flex items-center gap-2 font-medium text-mint">
            <Seedling />
            {cycle ? cycle.name : "Sprout2STEM recruitment"}
          </p>
          <h1 id="hero-title" className="mt-4 max-w-[16ch] text-[2.6rem] leading-[1.04] font-extrabold text-white sm:text-[3.5rem] lg:text-[4rem]">
            Help younger students grow into scientists, builders and makers.
          </h1>
          <p className="mt-5 max-w-[54ch] text-[1.15rem] leading-relaxed text-mint">
            {cycle?.description ||
              "Sprout2STEM is run by students. We're looking for people who want to teach, organize and build STEM opportunities in our community."}
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-3">
            {isOpen ? (
              <LinkButton href="/apply" variant="sun" className="px-7 text-[1.05rem]">
                Request an interview
              </LinkButton>
            ) : (
              <p className="rounded-2xl bg-pine-2 px-4 py-3 text-mint">
                Interview requests aren&apos;t open right now.
                {cycle?.opens_at && <> The next round opens {formatDate(cycle.opens_at, tz)}.</>}
              </p>
            )}
            {isOpen && <p className="text-mint">No account needed: fill in one form, then pick your interview time.</p>}
          </div>
          {isOpen && cycle?.closes_at && <p className="mt-2 text-[0.95rem] text-mint">Requests close {formatDate(cycle.closes_at, tz)}.</p>}

          {cycle && (
            <section aria-labelledby="timeline-title" className="mt-14 lg:mt-16">
              <h2 id="timeline-title" className="font-sans text-[1rem] font-bold text-mint">How this round works</h2>
              <div className="mt-3">
                <GrowthPlate
                  label="Recruitment timeline"
                  steps={[
                    {
                      title: "Request an interview",
                      detail: <>Fill in one form: about you, the department you&apos;d like to join, its questions, and when you&apos;re free.</>,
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

      <div className="mx-auto max-w-5xl px-1 py-16 sm:px-2 sm:py-20">
        {cycleTracks.length > 0 && (
          <section aria-labelledby="departments-title">
            <h2 id="departments-title" className="text-[1.9rem] sm:text-[2.2rem]"><Ink>Departments recruiting this round</Ink></h2>
            <p className="mt-2 max-w-[60ch] text-ink-2">You&apos;ll choose one in the form, and answer a few questions from that department.</p>
            <ul className="mt-9 grid gap-x-12 gap-y-9 sm:grid-cols-2">
              {cycleTracks.map((t, i) => (
                <li key={t.id} className="flex gap-4">
                  <Specimen index={i} />
                  <div className="min-w-0">
                    <h3 className="text-[1.3rem]">{t.department_name}</h3>
                    <p className="mt-1 text-ink-2">{t.description || t.department_description || "Description coming soon."}</p>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section aria-labelledby="expect-title" className="card mt-16 grid gap-8 overflow-hidden rounded-[22px] p-6 sm:grid-cols-[1.2fr_1fr] sm:gap-0 sm:p-0">
          <div className="sm:border-r sm:border-line sm:p-9">
            <h2 id="expect-title" className="text-[1.5rem]"><Ink>What to expect in an interview</Ink></h2>
            <ul className="mt-5 space-y-3.5 text-ink-2">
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
          <div className="sm:bg-paper/60 sm:p-9">
            <h2 className="text-[1.5rem]"><Ink>Your information</Ink></h2>
            <p className="mt-5 text-ink-2">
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
