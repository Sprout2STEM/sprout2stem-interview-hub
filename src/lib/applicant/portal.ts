import "server-only";
import { withApplicant } from "@/lib/db/context";
import { applicantStatus, getLatestApplication, getProfile, type ApplicantStatus, type ApplicationRow, type Profile } from "./data";

export interface ApplicantInterview {
  id: string;
  starts_at: Date;
  ends_at: Date;
  mode: "online" | "in_person";
  status: string;
  reschedule_count: number;
  location_name: string | null;
  location_details: string | null;
}

export interface ApplicantDecision {
  id: string;
  outcome: "accept" | "waitlist" | "decline";
  released_at: Date;
  track_name: string | null;
  offer_id: string | null;
  offer_response: string | null;
  respond_by: Date | null;
}

export interface InterviewRequest {
  id: string;
  status: "pending" | "approved" | "declined";
  preferred_times: string;
  format: "online" | "in_person" | "either";
  notes: string | null;
  decision_note: string | null;
  created_at: Date;
}

export interface PortalState {
  profile: Profile;
  application: ApplicationRow | null;
  status: ApplicantStatus | null;
  guardian: "not_required" | "acknowledged" | "pending" | "not_requested";
  interview: ApplicantInterview | null;
  pastInterviews: number;
  decision: ApplicantDecision | null;
  request: InterviewRequest | null;
  unread: number;
  deletionPending: boolean;
  cycle: { name: string; closes_at: Date | null; reschedule_limit: number; reschedule_cutoff_hours: number; hear_back_note: string; min_interviewers: number } | null;
}

export async function getPortalState(userId: string): Promise<PortalState> {
  return withApplicant(userId, async (tx) => {
    const profile = (await getProfile(tx, userId))!;
    const application = await getLatestApplication(tx, userId);
    const status = application ? await applicantStatus(tx, application.id) : null;
    const [g] = await tx<{ s: PortalState["guardian"] }[]>`select hub.guardian_status(${userId}) as s`;
    let interview: ApplicantInterview | null = null;
    let pastInterviews = 0;
    let decision: ApplicantDecision | null = null;
    let cycle: PortalState["cycle"] = null;
    let request: InterviewRequest | null = null;
    if (application) {
      const rows = await tx<ApplicantInterview[]>`
        select i.id, i.starts_at, i.ends_at, i.mode, i.status, i.reschedule_count, l.name as location_name, l.details as location_details
        from hub.interviews i left join hub.locations l on l.id = i.location_id
        where i.application_id = ${application.id} and i.status in ('scheduled', 'in_progress')
        order by i.starts_at limit 1`;
      interview = rows[0] ?? null;
      const [past] = await tx<{ n: number }[]>`
        select count(*)::int as n from hub.interviews where application_id = ${application.id} and status in ('completed', 'no_show')`;
      pastInterviews = past?.n ?? 0;
      const d = await tx<ApplicantDecision[]>`
        select d.id, d.outcome, d.released_at, t.name as track_name, o.id as offer_id, o.response as offer_response, o.respond_by
        from hub.decisions d left join hub.tracks t on t.id = d.track_id left join hub.offers o on o.decision_id = d.id
        where d.application_id = ${application.id}`;
      decision = d[0] ?? null;
      const [c] = await tx<NonNullable<PortalState["cycle"]>[]>`
        select name, closes_at, reschedule_limit, reschedule_cutoff_hours, hear_back_note, min_interviewers from hub.cycles where id = ${application.cycle_id}`;
      cycle = c ?? null;
      const [r] = await tx<InterviewRequest[]>`
        select id, status, preferred_times, format, notes, decision_note, created_at from hub.interview_requests where application_id = ${application.id}`;
      request = r ?? null;
    }
    const [u] = await tx<{ n: number }[]>`select count(*)::int as n from hub.notifications where user_id = ${userId} and read_at is null`;
    const del = await tx`select 1 from hub.deletion_requests where subject_user_id = ${userId} and status = 'received'`;
    return { profile, application, status, guardian: g?.s ?? "not_required", interview, pastInterviews, decision, request, unread: u?.n ?? 0, deletionPending: del.length > 0, cycle };
  });
}
