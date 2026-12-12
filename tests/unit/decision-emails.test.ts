import { describe, expect, it } from "vitest";
import { decisionEmail, OUTCOME_LABEL } from "@/lib/decisions/emails";
import { SIGNATURE } from "@/lib/email/signature";

const base = { firstName: "Robin", department: "Tutoring & Mentoring" };

describe("decision emails", () => {
  it("welcomes an accepted applicant to their department and says what happens next", () => {
    const e = decisionEmail({ ...base, outcome: "accept" });
    expect(e.subject).toBe("Welcome to Sprout2STEM, Robin!");
    expect(e.text.startsWith("Hi Robin,")).toBe(true);
    expect(e.text).toContain("We'd love you to join the Tutoring & Mentoring team.");
    expect(e.text).toContain("The Tutoring & Mentoring team will email you soon about your first meeting.");
    expect(e.text.endsWith(SIGNATURE)).toBe(true);
  });

  it("tells a waitlisted applicant they'll hear right away if a spot opens", () => {
    const e = decisionEmail({ ...base, outcome: "waitlist" });
    expect(e.subject).toBe("Your Sprout2STEM interview: you're on the waitlist");
    expect(e.text).toContain("If a spot opens this round, we'll email you right away.");
  });

  it("declines kindly and invites them to apply again", () => {
    const e = decisionEmail({ ...base, outcome: "decline" });
    expect(e.subject).toBe("Your Sprout2STEM interview");
    expect(e.text).toContain("we can't offer you a spot this round");
    expect(e.text).toContain("You're welcome to apply again in a future round.");
  });

  it("adds the team's note only when there is one", () => {
    expect(decisionEmail({ ...base, outcome: "accept", note: "  See you Saturday!  " }).text).toContain("A note from the team:\nSee you Saturday!");
    expect(decisionEmail({ ...base, outcome: "accept", note: "   " }).text).not.toContain("A note from the team");
  });

  it("explains the copy to a guardian", () => {
    const e = decisionEmail({ ...base, outcome: "accept", forGuardian: true });
    expect(e.text.startsWith("Hello,\n\nYou're getting a copy because Robin is under 18.")).toBe(true);
    expect(e.text).not.toContain("Hi Robin,");
  });

  it("names each outcome plainly", () => {
    expect(OUTCOME_LABEL).toEqual({ accept: "Accepted", waitlist: "Waitlist", decline: "Not this time" });
  });
});
