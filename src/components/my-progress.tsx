import { PixelIcon } from "./sea/pixel-icon";
import { Boat } from "./sea/shapes";

const STEPS = ["Request an interview", "Pick your time", "Interview", "Hear back"] as const;

/** The round's four steps, with the applicant's own place marked (aria-current="step"): the boat is where they are. */
export function MyProgress({ current, heardBack }: { current: 1 | 2 | 3; heardBack: boolean }) {
  return (
    <ol aria-label="Your progress" className="card progress">
      {STEPS.map((title, i) => {
        const done = i < current || (heardBack && i === 3);
        const here = i === current;
        return (
          <li key={title} aria-current={here ? "step" : undefined} data-state={here ? "here" : done ? "done" : "later"} data-reached={i <= current ? "" : undefined}>
            <span aria-hidden="true" className="progress-mark font-bold">
              {here ? <Boat /> : done ? <PixelIcon name="check" className="" plain /> : i + 1}
            </span>
            <span className={`text-[0.88rem] leading-tight sm:text-[0.98rem] ${here ? "font-bold text-sun" : "text-ink-2"}`}>
              {title}
              <span className="sr-only">{here ? ", you are here" : done ? ", done" : ", still to come"}</span>
            </span>
            {here && <span aria-hidden="true" className="text-[0.82rem] text-ink-2">{heardBack ? "Check your email" : "You are here"}</span>}
          </li>
        );
      })}
    </ol>
  );
}
