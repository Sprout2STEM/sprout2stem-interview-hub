import { Plant } from "./growth-plate";
import { ScrollSway } from "./scroll-sway";

const STEPS = ["Request an interview", "Pick your time", "Interview", "Hear back"] as const;

/**
 * The applicant's own plant: the round's four steps drawn small, seed to bloom, with where they are
 * now marked (aria-current="step"). The plants lean as the page scrolls and spring back (scroll-sway.tsx).
 */
export function MyProgress({ current, heardBack }: { current: 1 | 2 | 3; heardBack: boolean }) {
  return (
    <ScrollSway>
    <ol aria-label="Your progress" className="card grid grid-cols-4 gap-1 rounded-[var(--radius-panel)] px-2 py-3 sm:px-4">
      {STEPS.map((title, i) => {
        const done = i < current || (heardBack && i === 3);
        const here = i === current;
        return (
          <li key={title} aria-current={here ? "step" : undefined} className="flex flex-col items-center text-center">
            <Plant stage={i} faint={!done && !here} tone="pine" className="progress-plant h-[56px] w-[60px] sm:h-[70px] sm:w-[75px]" />
            <span className={`mt-1 text-[0.82rem] leading-tight sm:text-[0.92rem] ${here ? "font-bold text-leaf-dark" : done ? "text-ink-2" : "text-ink-3"}`}>
              {title}
              <span className="sr-only">{here ? ", you are here" : done ? ", done" : ", still to come"}</span>
            </span>
            {here && (
              <span aria-hidden="true" className="mt-1 rounded-full bg-sun px-2 text-[0.72rem] font-bold text-amber-ink">
                {heardBack ? "Check your email" : "You are here"}
              </span>
            )}
          </li>
        );
      })}
    </ol>
    </ScrollSway>
  );
}
