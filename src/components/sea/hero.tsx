import type { ReactNode } from "react";
import { Boat, Cloud, Fish, Waves } from "./shapes";

/** The home page's sky: clouds, a pixel sun, and the boat riding the waterline (globals.css moves them gently). */
export function HeroSky({ children }: { children: ReactNode }) {
  return (
    <div className="hero-sky">
      <div aria-hidden="true">
        <span className="hero-sun" />
        {["c1", "c2", "c3", "c4", "c5", "c6"].map((c) => <Cloud key={c} className={c} />)}
        <Boat className="hero-boat" />
        <Waves />
      </div>
      {children}
    </div>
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
