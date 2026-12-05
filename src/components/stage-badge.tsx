import { Badge } from "./ui";

const STAGE_LABEL: Record<string, string> = {
  new: "New", screening: "Screening", screened_out: "Not progressing", interview: "Interview", deliberation: "Deliberation", decided: "Decided",
};

export function StageBadge({ stage, decision }: { stage: string; decision?: string | null }) {
  if (stage === "decided" && decision) {
    const label = { accept: "Accept", waitlist: "Waitlist", decline: "Decline" }[decision] ?? decision;
    return <Badge tone={decision === "accept" ? "leaf" : decision === "waitlist" ? "pollen" : "neutral"}>{label}</Badge>;
  }
  return <Badge tone={stage === "interview" ? "sky" : stage === "deliberation" ? "pollen" : "neutral"}>{STAGE_LABEL[stage] ?? stage}</Badge>;
}
