import { cookies, headers } from "next/headers";
import { requestNow } from "@/lib/time";
import { HeroSky } from "@/components/cinema/hero-sky";
import { GrowScene } from "@/components/cinema/grow-scene";
import { fallbackPlace, parsePlaceCookie, placeFromHeaders, PLACE_COOKIE } from "@/lib/sky/place";
import { skyFor } from "@/lib/sky/weather";
import { Parallax } from "@/components/cinema/parallax";
import { Rail, type RailStep } from "@/components/cinema/rail";
import { Magnetic, Tilt } from "@/components/cinema/springs";
import { PacketGrid } from "@/components/cinema/packets";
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
    <span aria-hidden="true" className="specimen inline-flex size-12 shrink-0 items-center justify-center rounded-full border border-white/10 bg-leaf-tint">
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

export default async function LandingPage() {
  const { chapter, cycles, tracks, support } = await getPublicData();
  const cycle = openCycle(cycles) ?? cycles.find((c) => c.status !== "archived");
  const isOpen = !!openCycle(cycles);
  const tz = chapter.timezone;
  const cycleTracks = cycle ? tracks.filter((t) => t.cycle_id === cycle.id) : [];
  const now = requestNow();
  // The hero's sky: the place the visitor chose, else where they are (approximate), else our town.
  const chosen = parsePlaceCookie((await cookies()).get(PLACE_COOKIE)?.value);
  const sky = await skyFor(chosen ?? placeFromHeaders(await headers()) ?? fallbackPlace(), new Date(now));
  // The round's four chapters, named for the parts of the plant (the hero's callouts and "Watch it grow").
  const chapters = {
    roots: { label: "Roots · I", detail: "One form, no account" },
    stem: { label: "Stem · III", detail: cycle ? `40 minutes with ${panelWords(cycle.min_interviewers)}` : "A 40-minute interview" },
    leaves: { label: "Leaves · II", detail: "Pick your time right after" },
    bloom: { label: "Bloom · IV", detail: "Hear back by email" },
  };
  const stepState = (start?: Date | null, end?: Date | null): RailStep["state"] => {
    if (end && end.getTime() < now) return "done";
    if (start && start.getTime() <= now) return "current";
    return "upcoming";
  };

  return (
    <div>
      {/* Frame 1: the hero shot. */}
      <section aria-labelledby="hero-title" className="hero-shot relative overflow-hidden">
        <Parallax className="shot-camera relative flex flex-col">
          {/* On wide screens the words lie over the picture: only the words catch the pointer, so the flower can still bloom. */}
          <div className="relative z-10 order-1 mx-auto w-full max-w-6xl px-4 pt-10 pb-6 sm:px-6 lg:pointer-events-none lg:absolute lg:inset-0 lg:flex lg:items-center lg:py-0">
          <div className="depth-near lg:pointer-events-auto lg:max-w-[30rem] xl:max-w-[34rem]">
            <p className="chapter-label">{cycle ? cycle.name : "Sprout2STEM recruitment"}</p>
            <h1 id="hero-title" className="mt-5 text-[3.1rem] leading-[0.98] sm:text-[4.4rem] lg:text-[5.2rem]">
              <span className="block">Help younger students <em className="italic">grow</em></span>{" "}
              <span className="mt-4 block font-sans text-[1.12rem] leading-snug font-extrabold tracking-[0.01em] sm:text-[1.3rem]">into scientists, builders and makers.</span>
            </h1>
            <p className="mt-6 max-w-[34em] text-[1.08rem] leading-relaxed text-ink-2">
              {cycle?.description ||
                "Sprout2STEM is run by students. We're looking for people who want to teach, organize and build STEM opportunities in our community."}
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
              {isOpen ? (
                <Magnetic>
                  <LinkButton href="/apply" className="min-h-12 px-7 text-[1.02rem]">Request an interview</LinkButton>
                </Magnetic>
              ) : (
                <p className="card rounded-2xl px-4 py-3 text-ink-2">
                  Interview requests aren&apos;t open right now.
                  {cycle?.opens_at && <> The next round opens {formatDate(cycle.opens_at, tz)}.</>}
                </p>
              )}
              {isOpen && <p className="max-w-[24em] text-[0.95rem] text-ink-3">No account needed: fill in one form, then pick your interview time.</p>}
            </div>
          </div>
          </div>
          <div className="order-2">
            <HeroSky initial={sky} chosen={!!chosen} {...chapters} />
          </div>
        </Parallax>
        <div className="relative mx-auto flex max-w-6xl flex-wrap justify-between gap-x-4 gap-y-1 px-4 py-4 text-[0.76rem] tracking-[0.1em] text-ink-3 uppercase sm:px-6">
          <span>Sprout2STEM · Interview Hub</span>
          {isOpen && cycle?.closes_at && <span>Requests close {formatDate(cycle.closes_at, tz)}</span>}
        </div>
      </section>

      {/* Watch it grow: scrolling plays the clover growing from a seed, each chapter lighting as its part grows. */}
      <GrowScene {...chapters} />

      {/* Frame 2: the rail. */}
      {cycle && (
        <div className="mt-16 lg:mt-8">
          <Rail
            label="Recruitment timeline"
            header={
              <div className="flex flex-wrap items-end justify-between gap-6">
                <div>
                  <p className="chapter-label">How this round works</p>
                  <h2 id="timeline-title" className="mt-3 text-[2.4rem] sm:text-[3.3rem]">Four chapters, seed to bloom</h2>
                </div>
                <div className="flex items-end gap-6">
                  <p aria-hidden="true" className="rail-hint text-[0.78rem] tracking-[0.12em] text-ink-3 uppercase">Scroll or drag to travel the rail →</p>
                  <div className="relative hidden h-24 w-44 sm:block"><SeasonDecor season={season(new Date(now), tz)} /></div>
                </div>
              </div>
            }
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
              { title: "Hear back", detail: cycle.hear_back_note, state: "upcoming" },
            ]}
          />
        </div>
      )}

      <div className="mx-auto max-w-6xl px-4 pt-20 sm:px-6">
        {cycleTracks.length > 0 && (
          <section aria-labelledby="departments-title">
            <p className="chapter-label">The teams</p>
            <h2 id="departments-title" className="mt-3 text-[2.2rem] sm:text-[2.9rem]"><Ink>Departments recruiting this round</Ink></h2>
            <p className="mt-3 max-w-[60ch] text-ink-2">You&apos;ll choose one in the form, and answer a few questions from that department.</p>
            <PacketGrid className="packets mt-10 grid gap-5 sm:grid-cols-2">
              {cycleTracks.map((t, i) => (
                <li key={t.id} className="h-full">
                  <Tilt className="card flex h-full gap-4 rounded-[var(--radius-panel)] p-6">
                    <Specimen index={i} />
                    <div className="min-w-0">
                      <h3 className="text-[1.15rem]">{t.department_name}</h3>
                      <p className="mt-1.5 text-ink-2">{t.description || t.department_description || "Description coming soon."}</p>
                    </div>
                  </Tilt>
                </li>
              ))}
            </PacketGrid>
          </section>
        )}

        <section aria-labelledby="expect-title" className="card mt-20 grid gap-8 overflow-hidden rounded-[22px] p-6 sm:grid-cols-[1.2fr_1fr] sm:gap-0 sm:p-0">
          <div className="sm:border-r sm:border-white/10 sm:p-9">
            <h2 id="expect-title" className="text-[1.9rem]"><Ink>What to expect in an interview</Ink></h2>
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
          <div className="sm:bg-white/[0.02] sm:p-9">
            <h2 className="text-[1.9rem]"><Ink>Your information</Ink></h2>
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
