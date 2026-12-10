/** Every application has a permanent number, shown as an Applicant ID like S2S-0007. */
export function applicantId(n: number | string | bigint | null | undefined): string {
  if (n === null || n === undefined || n === "") return "—";
  return `S2S-${String(n).padStart(4, "0")}`;
}

export type InterviewStatusLabel = "Not scheduled" | "Scheduled" | "Interviewed" | "Missed interview" | "Accepted" | "Rejected" | "Waitlisted";

/**
 * One word for where an applicant is: the decision once there is one, otherwise their latest
 * interview (cancelled ones don't count).
 */
export function interviewStatus(interview: string | null | undefined, decision: string | null | undefined): InterviewStatusLabel {
  if (decision === "accept") return "Accepted";
  if (decision === "decline") return "Rejected";
  if (decision === "waitlist") return "Waitlisted";
  if (interview === "completed") return "Interviewed";
  if (interview === "no_show") return "Missed interview";
  if (interview === "scheduled" || interview === "in_progress") return "Scheduled";
  return "Not scheduled";
}

export const INTERVIEW_STATUS_TONE: Record<InterviewStatusLabel, "neutral" | "leaf" | "sky" | "pollen" | "danger"> = {
  "Not scheduled": "neutral",
  Scheduled: "sky",
  Interviewed: "pollen",
  "Missed interview": "danger",
  Accepted: "leaf",
  Rejected: "danger",
  Waitlisted: "pollen",
};
