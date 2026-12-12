import type { ReactNode } from "react";
import { cx } from "./ui";

export interface TimelineStep {
  title: string;
  detail?: ReactNode;
  state: "done" | "current" | "upcoming" | "stopped";
}

/**
 * The Hub's signature element: progress drawn as a growing stem. Completed steps are filled
 * leaves, the current step is an open bud, upcoming steps are faint. State is also conveyed in
 * text for screen readers.
 */
export function GrowthTimeline({ steps, label }: { steps: TimelineStep[]; label: string }) {
  return (
    <ol aria-label={label} className="relative">
      {steps.map((step, i) => {
        const last = i === steps.length - 1;
        return (
          <li key={step.title} className="relative flex gap-4 pb-7 last:pb-0">
            {!last && (
              <span
                aria-hidden="true"
                className={cx("absolute left-[15px] top-8 bottom-0 w-[2.5px] rounded-full", step.state === "done" ? "grow-stem bg-leaf shadow-[0_0_10px_rgba(61,220,124,0.5)]" : "bg-line")}
              />
            )}
            <span className="relative z-10 mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-paper">
              <Leaf state={step.state} />
            </span>
            <div className="min-w-0 pt-1">
              <p className={cx("font-semibold", step.state === "upcoming" && "text-ink-3")}>
                {step.title}
                <span className="sr-only">
                  {" — "}
                  {{ done: "completed", current: "current step", upcoming: "not started", stopped: "stopped" }[step.state]}
                </span>
              </p>
              {step.detail && <div className={cx("mt-0.5", step.state === "upcoming" ? "text-ink-3" : "text-ink-2")}>{step.detail}</div>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function Leaf({ state }: { state: TimelineStep["state"] }) {
  if (state === "done") {
    return (
      <svg viewBox="0 0 32 32" className="size-8" aria-hidden="true">
        <circle cx="16" cy="16" r="15" fill="var(--color-leaf)" />
        <path d="M10 17.5l4 4 8-9" stroke="var(--color-sprout-ink)" strokeWidth="2.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  if (state === "current") {
    return (
      <svg viewBox="0 0 32 32" className="size-8" aria-hidden="true">
        <circle cx="16" cy="16" r="14" fill="var(--color-leaf-tint)" stroke="var(--color-leaf)" strokeWidth="2.5" />
        <path d="M16 22v-6.5M16 16c0-3.6-2.6-5.6-6-5.6 0 3.6 2.6 5.6 6 5.6Zm0-1.6c0-3 2.2-5 5.2-5 0 3-2.2 5-5.2 5Z" fill="var(--color-leaf)" stroke="var(--color-leaf)" strokeWidth="1.2" strokeLinecap="round" />
      </svg>
    );
  }
  if (state === "stopped") {
    return (
      <svg viewBox="0 0 32 32" className="size-8" aria-hidden="true">
        <circle cx="16" cy="16" r="14" fill="var(--color-sunken)" stroke="var(--color-ink-3)" strokeWidth="2" />
        <path d="M11 16h10" stroke="var(--color-ink-3)" strokeWidth="2.4" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 32 32" className="size-8" aria-hidden="true">
      <circle cx="16" cy="16" r="13" fill="var(--color-surface)" stroke="var(--color-line-strong)" strokeWidth="2" strokeDasharray="3 3" />
    </svg>
  );
}
