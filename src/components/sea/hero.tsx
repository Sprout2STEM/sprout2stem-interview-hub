import type { ReactNode } from "react";
import { MotionToggle } from "./motion-toggle";
import { Boat, Cloud, Fish, Waves } from "./shapes";

/**
 * The home page's sky: clouds, a pixel sun, and the boat riding the waterline. The living sea
 * (engine.ts) makes it real: the boat floats and can be picked up, the clouds give way to the pointer.
 */
export function HeroSky({ children }: { children: ReactNode }) {
  return (
    <div className="hero-sky">
      <div aria-hidden="true">
        <span className="hero-sun" />
        {["c1", "c2", "c3", "c4", "c5", "c6"].map((c) => <Cloud key={c} className={c} />)}
        <span className="hero-boat"><Boat /></span>
        <Waves />
        <canvas data-sea-sky data-sea-own className="sea-sky" />
      </div>
      <MotionToggle />
      {children}
    </div>
  );
}

/** The big title, a letter at a time so each one can float; it's read out and copied as plain words. */
export function FloatingTitle({ id, className, children: words }: { id: string; className: string; children: string }) {
  return (
    <h1 id={id} className={className}>
      <span className="sr-only">{words}</span>
      <span aria-hidden="true">
        {words.split(" ").map((word, i) => (
          <span key={i}>
            {i > 0 && " "}
            <span className="hero-word">{[...word].map((letter, k) => <span key={k} data-letter className="hero-letter">{letter}</span>)}</span>
          </span>
        ))}
      </span>
    </h1>
  );
}

/** Just under the waterline: beams of light, two fish, and the page's main message and button. */
export function HeroWater({ children }: { children: ReactNode }) {
  return (
    <div className="hero-water">
      <div aria-hidden="true">
        <span className="hero-ray r1" /><span className="hero-ray r2" /><span className="hero-ray r3" /><span className="hero-ray r4" />
        <span className="swims"><Fish size={44} /></span>
        <span className="swims late"><Fish size={30} /></span>
      </div>
      <div className="relative">{children}</div>
    </div>
  );
}
