import Link from "next/link";
import { departmentPicture, PixelIcon, type PixelPicture } from "@/components/sea/pixel-icon";
import { FloatingTitle, HeroSky, HeroWater } from "@/components/sea/hero";
import { Badge, LinkButton } from "@/components/ui";
import { formatDate } from "@/lib/format";
import { panelPromise, panelWords } from "@/lib/panel";
import { getPublicData, openCycle } from "@/lib/public";
import { requestNow } from "@/lib/time";

export const dynamic = "force-dynamic";

type StepState = "done" | "open" | "later";

export default async function LandingPage() {
  const { chapter, cycles, tracks, support } = await getPublicData();
  const open = openCycle(cycles);
  const cycle = open ?? cycles.find((c) => c.status !== "archived");
  const tz = chapter.timezone;
  const departments = cycle ? tracks.filter((t) => t.cycle_id === cycle.id) : [];
  const now = requestNow();
  const stateOf = (start?: Date | null, end?: Date | null): StepState => {
    if (end && end.getTime() < now) return "done";
    return start && start.getTime() <= now ? "open" : "later";
  };
  const steps: { title: string; detail: React.ReactNode; picture: PixelPicture; state: StepState }[] = cycle
    ? [
        { title: "Request an interview", picture: "form", state: stateOf(cycle.opens_at, cycle.closes_at), detail: "Fill in one form: about you, the department you'd like to join, and its questions." },
        { title: "Pick your time", picture: "calendar", state: stateOf(cycle.opens_at, cycle.interviews_end), detail: "Right after you send it, choose an interview time that suits you." },
        { title: "Interview", picture: "talk", state: stateOf(cycle.interviews_start, cycle.interviews_end), detail: `About 40 minutes with ${panelWords(cycle.min_interviewers)}, online or in person.` },
        { title: "Hear back", picture: "mail", state: "later", detail: cycle.hear_back_note },
      ]
    : [];

  return (
    <>
      <section aria-labelledby="hero-title">
        <HeroSky>
          <p className="hero-where">{cycle ? cycle.name : "Student recruitment"}</p>
          <FloatingTitle id="hero-title" className="hero-title">Join Sprout2STEM</FloatingTitle>
        </HeroSky>
        <HeroWater>
          <p className="mx-auto max-w-[24em] text-[1.35rem] leading-snug font-bold sm:text-[1.6rem]">Help younger students grow into scientists, builders and makers.</p>
          <p className="mx-auto mt-3 max-w-[60ch]">
            {cycle?.description || "Sprout2STEM is run by students. We're looking for people who want to teach, organize and build STEM opportunities in our community."}
          </p>
          {open ? (
            <>
              <p className="mt-6"><LinkButton href="/apply" data-solid className="btn-beacon min-h-14 px-8 text-[1.25rem]">Request an interview</LinkButton></p>
              <ul className="mt-6 flex flex-wrap justify-center gap-x-7 gap-y-1 font-bold">
                {open.closes_at && <li>Requests close {formatDate(open.closes_at, tz)}</li>}
                <li>Ages 13 and up</li>
                <li>No account needed</li>
              </ul>
            </>
          ) : (
            <p className="card mx-auto mt-6 max-w-lg px-5 py-4 font-bold">
              Interview requests aren&apos;t open right now.
              {cycle?.opens_at && cycle.opens_at.getTime() > now && <> The next round opens {formatDate(cycle.opens_at, tz)}.</>}
            </p>
          )}
        </HeroWater>
      </section>

      <div className="mx-auto max-w-6xl space-y-14 px-4 pt-6 sm:px-6">
        {steps.length > 0 && (
          <section aria-labelledby="steps-title">
            <h2 id="steps-title" className="text-[1.9rem] sm:text-[2.3rem]">How it works</h2>
            <ol className="steps mt-5">
              {steps.map((s, i) => (
                <li key={s.title} className="card hud p-5">
                  <div className="flex items-center justify-between gap-3">
                    <PixelIcon name={s.picture} />
                    {s.state === "open" && <Badge tone="leaf">{s.title === "Interview" ? "Happening now" : "Open now"}</Badge>}
                    {s.state === "done" && <Badge>Finished</Badge>}
                  </div>
                  <h3 className="mt-3 text-[1.15rem]">{i + 1}. {s.title}</h3>
                  <p className="mt-1 text-ink-2">{s.detail}</p>
                </li>
              ))}
            </ol>
          </section>
        )}

        {departments.length > 0 && (
          <section aria-labelledby="departments-title">
            <h2 id="departments-title" className="text-[1.9rem] sm:text-[2.3rem]">Departments recruiting this round</h2>
            <p className="mt-2 max-w-[60ch]">You&apos;ll choose one in the form, and answer a few questions from that department.</p>
            <ul className="mt-5 grid gap-5 sm:grid-cols-2">
              {departments.map((t) => (
                <li key={t.id} className="card hud flex gap-4 p-5">
                  <PixelIcon name={departmentPicture(t.department_name)} />
                  <div className="min-w-0">
                    <h3 className="text-[1.15rem]">{t.department_name}</h3>
                    <p className="mt-1 text-ink-2">{t.description || t.department_description || "Description coming soon."}</p>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        <div className="grid gap-8 lg:grid-cols-[1.35fr_1fr]">
          <section aria-labelledby="expect-title" className="cream-panel p-6 sm:p-8">
            <h2 id="expect-title" className="text-[1.6rem]">What to expect in an interview</h2>
            <ul className="mt-4 list-[square] space-y-2.5 pl-5">
              <li>{panelPromise(cycle?.min_interviewers)}</li>
              <li>Every applicant is asked questions from the same department kit and scored on the same rubric.</li>
              <li>Interviews are never recorded.</li>
              <li>You can ask for accommodations, such as extra time or captions.</li>
            </ul>
          </section>
          <section aria-labelledby="information-title" className="card p-6 sm:p-8">
            <h2 id="information-title" className="text-[1.6rem]">Your information</h2>
            <p className="mt-4 text-ink-2">
              We collect only what we need to arrange your interview, and only the recruitment team sees it. You can ask us to delete it at any time.
            </p>
            <p className="mt-3"><Link href="/privacy">Read the privacy notice</Link></p>
            {support && <p className="mt-3 text-ink-2">Questions? Email <a href={`mailto:${support}`}>{support}</a>.</p>}
          </section>
        </div>
      </div>
    </>
  );
}
