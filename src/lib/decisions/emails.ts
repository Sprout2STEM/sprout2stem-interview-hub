// The decision emails. Pure functions with no server imports, so the team's preview on the request
// page and the email the Hub sends are the same text.
import { SIGNATURE } from "@/lib/email/signature";

export type Outcome = "accept" | "waitlist" | "decline";

export const OUTCOME_LABEL: Record<Outcome, string> = { accept: "Accepted", waitlist: "Waitlist", decline: "Not this time" };

export function isOutcome(v: unknown): v is Outcome {
  return v === "accept" || v === "waitlist" || v === "decline";
}

export function decisionEmail(r: { outcome: Outcome; firstName: string; department: string; note?: string; forGuardian?: boolean }): { subject: string; text: string } {
  const opening = r.forGuardian ? `Hello,\n\nYou're getting a copy because ${r.firstName} is under 18.` : `Hi ${r.firstName},`;
  const note = r.note?.trim() ? ["", `A note from the team:\n${r.note.trim()}`] : [];
  const body: Record<Outcome, { subject: string; lines: string[] }> = {
    accept: {
      subject: `Welcome to Sprout2STEM, ${r.firstName}!`,
      lines: [
        `Thank you for interviewing with us. We'd love you to join the ${r.department} team.`,
        "",
        `The ${r.department} team will email you soon about your first meeting. If you have questions before then, reply to this email.`,
      ],
    },
    waitlist: {
      subject: "Your Sprout2STEM interview: you're on the waitlist",
      lines: [
        `Thank you for interviewing with us for ${r.department}. We had more strong applicants than spots, so we've put you on our waitlist.`,
        "",
        "If a spot opens this round, we'll email you right away. You don't need to do anything in the meantime.",
      ],
    },
    decline: {
      subject: "Your Sprout2STEM interview",
      lines: [
        `Thank you for interviewing with us for ${r.department}. We're sorry: we can't offer you a spot this round.`,
        "",
        "You're welcome to apply again in a future round. If you'd like to know more, reply to this email.",
      ],
    },
  };
  const { subject, lines } = body[r.outcome];
  return { subject, text: [opening, "", ...lines, ...note].join("\n") + SIGNATURE };
}
