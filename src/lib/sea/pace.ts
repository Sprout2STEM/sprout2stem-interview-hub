/**
 * How much of the sea this computer can show smoothly. It looks at two seconds of frames at a time, so
 * one hiccup (a page loading, say) doesn't count for much: too many late frames and there's less to
 * draw; a good long run and it goes back up a step, but not again and again.
 *
 * Some browsers show 30 frames a second on purpose (battery saver, an iPhone in Low Power Mode). That's
 * steady, not slow, and drawing less wouldn't change it: so frames count as late against the browser's own beat.
 */
export type Verdict = "keep" | "less" | "least" | "more" | "stop";
const WINDOW = 2000;
/** The longest beat that still looks smooth: 30 frames a second, with a little slack. */
const SLOWEST_BEAT = 35.5;

export class Pace {
  private from = -1;
  private gaps: number[] = [];
  /** The browser's own beat, ms: the usual gap when nothing holds it up. */
  beat = 16.7;
  private good = 0;
  private climbs = 0;

  /**
   * One browser frame, `since` ms after the one before; `work` is how long the sea takes to draw, `tier`
   * how much it's drawing now (1 the least). Answers at the end of each window, "keep" in between.
   */
  frame(now: number, since: number, work: number, tier: number, best: number): Verdict {
    if (this.from < 0) this.from = now;
    if (since > 400) return "keep"; // the tab was in the background
    this.gaps.push(since);
    if (now - this.from < WINDOW) return "keep";
    const gaps = this.gaps.sort((a, b) => a - b), n = gaps.length;
    this.from = now;
    this.gaps = [];
    this.beat = Math.min(SLOWEST_BEAT, Math.max(16.7, gaps[Math.floor(n * 0.25)]!));
    const over = (ms: number) => gaps.filter((g) => g > ms).length / n;
    const late = over(this.beat * 1.5), veryLate = over(this.beat > 25 ? this.beat * 1.15 : 37);
    if (tier <= 1 && veryLate > 0.5) return "stop";
    if (tier > 1 && (late > 0.3 || veryLate > 0.5 || work > 11)) {
      this.good = 0;
      return veryLate > 0.5 ? "least" : "less";
    }
    this.good = late < 0.06 && work < 4 ? this.good + 1 : 0;
    if (tier < best && this.good >= 3 && this.climbs < 2) {
      this.good = 0;
      this.climbs++;
      return "more";
    }
    return "keep";
  }
}
