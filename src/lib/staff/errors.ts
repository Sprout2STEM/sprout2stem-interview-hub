import "server-only";

/** Maps database rule violations to plain-language messages for staff. */
export function staffError(e: unknown): string {
  const m = (e as Error)?.message ?? "";
  const map: [RegExp, string][] = [
    [/not_authorized|permission denied|row-level security/, "Your role doesn't allow this action."],
    [/not_found/, "That record wasn't found, or you don't have access to it."],
    [/two_interviewer_rule: (\d+) of (\d+)/, "At least two assigned interviewers must be present before admitting the applicant."],
    [/applicant_not_waiting/, "The applicant isn't in the waiting room."],
    [/conflict_of_interest/, "That interviewer declared a conflict of interest with this applicant."],
    [/validation: reason/, "Write a reason of at least 15 characters."],
    [/validation: rationale/, "Write a rationale of at least 20 characters."],
    [/validation: evidence/, "Each score needs at least 20 characters of evidence."],
    [/criteria need a score and evidence/, "Every criterion needs a score and at least 20 characters of evidence."],
    [/validation: recommendation/, "Choose an overall recommendation."],
    [/validation: track/, "Choose one of the applicant's departments."],
    [/validation: range/, "Choose a date range of up to 31 days."],
    [/validation: location/, "Choose a location for in-person slots."],
    [/already_final/, "This applicant already has a final decision. Use “Change decision” instead."],
    [/nothing_to_release/, "There are no unreleased decisions in this cycle."],
    [/not_submitted/, "Only submitted applications can be moved through stages."],
    [/use_finalize_decision/, "Use the decision page to finalize a decision."],
    [/launch_blocked: ([^\n]+)/, ""],
    [/immutable: ([^\n]+)/, ""],
    [/invalid_state: submitted/, "This scorecard is already submitted. Use an amendment to correct it."],
    [/subject_is_staff/, "This account belongs to a staff member and can't be deleted from here."],
    [/recording_needs_consent/, "The applicant hasn't agreed to recording, so this interview can't be recorded."],
    [/no_department/, "This applicant hasn't chosen a department yet."],
    [/validation: expiry/, "Choose an expiry date in the future."],
    [/validation: code/, "That password couldn't be created. Try again."],
    [/duplicate key/, "That already exists."],
  ];
  for (const [re, msg] of map) {
    const match = m.match(re);
    if (match) {
      if (msg) return msg;
      return (match[1] ?? m).replace(/^./, (c) => c.toUpperCase());
    }
  }
  console.error("[staff action]", m);
  return "Something went wrong. Try again, and tell the Super Admin if it keeps happening.";
}
