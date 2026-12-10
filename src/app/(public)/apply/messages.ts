/** What an applicant sees when an application password can't be used. */
export const ACCESS_PROBLEMS: Record<string, string> = {
  wrong: "That application password isn't right. Check it and try again.",
  expired: "This application password has expired. Ask the Sprout2STEM team for a new one.",
  revoked: "This application password was turned off. Ask the Sprout2STEM team for a new one.",
  used: "This application password has already been used. Each password is for one person, so ask the Sprout2STEM team for your own.",
  closed: "Applications aren't open right now.",
  already_applied: "You've already sent an application this round, so a password can't start another one. Sign in to see it.",
  staff: "You're signed in with a staff account. Sign out (or use a private window) to apply as an applicant.",
  error: "Something went wrong. Try again, and contact the Sprout2STEM team if it keeps happening.",
};

/** Turns a database error from hub.redeem_invite into one of ACCESS_PROBLEMS' keys. */
export function redeemProblem(message: string): string {
  const invite = message.match(/invite_(wrong|expired|revoked|used|closed)/)?.[1];
  if (invite) return invite;
  if (message.includes("already_applied")) return "already_applied";
  return "error";
}
