// Pages describe the interview panel from the round's panel size and never promise two interviewers
// when the round runs with one.
import { describe, expect, it } from "vitest";
import { panelPromise, panelWho, panelWords } from "../../src/lib/panel";

describe("panel wording", () => {
  it("describes a one-interviewer round without promising a second person", () => {
    expect(panelWords(1)).toBe("a student interviewer");
    expect(panelWho(1)).toBe("Your interviewer");
    expect(panelPromise(1)).not.toMatch(/two|one-on-one/i);
  });

  it("keeps the two-interviewer promise for rounds that need two or more", () => {
    expect(panelWords(2)).toBe("two student interviewers");
    expect(panelWho(3)).toBe("Three interviewers");
    expect(panelPromise(2)).toBe("Two interviewers are always present. You'll never interview one-on-one.");
  });

  it("falls back to the two-interviewer default when the size is unknown", () => {
    expect(panelWords(undefined)).toBe("two student interviewers");
    expect(panelWords(0)).toBe("two student interviewers");
  });
});
