import type { Metadata } from "next";
import { startMeetingAction } from "./actions";
import { ActionForm } from "@/components/action-form";
import { Badge, EmptyState, Field, LinkButton, PageHeader, Panel, Select, Table, td, th } from "@/components/ui";
import { hasRole, requireStaff } from "@/lib/auth/viewer";
import { withStaff } from "@/lib/db/context";
import { formatDateTime } from "@/lib/format";
import { requestNow } from "@/lib/time";

export const metadata: Metadata = { title: "Meetings" };
export const dynamic = "force-dynamic";

interface Meeting {
  id: string;
  starts_at: Date;
  ends_at: Date;
  status: string;
  applicant: string;
  department: string;
  mine: boolean;
  present: number;
  applicant_status: string | null;
}

interface Candidate {
  id: string;
  applicant: string;
  department: string | null;
  request: string | null;
  live: boolean;
}

/**
 * Interview meetings. The President or coordinator picks an applicant and starts a meeting now
 * (hub.start_meeting); the applicant is emailed and joins from their portal. Each meeting's room is
 * its interview page: join the room, start the video call, admit the applicant, and record if they
 * agreed. The President and coordinator see every meeting; interviewers see theirs.
 */
export default async function MeetingsPage({ searchParams }: { searchParams: Promise<{ started?: string }> }) {
  const viewer = await requireStaff();
  const { started } = await searchParams;
  const manager = hasRole(viewer, "president", "coordinator");
  const data = await withStaff(viewer.userId, async (tx) => ({
    meetings: await tx<Meeting[]>`
      select i.id, i.starts_at, i.ends_at, i.status, d.name as department,
             coalesce(p.preferred_name, p.first_name) || ' ' || p.last_name as applicant,
             hub.is_assigned(i.id) as mine,
             (select count(*)::int from hub.room_presence rp where rp.interview_id = i.id and rp.role = 'interviewer'
                and rp.status = 'present' and rp.last_seen_at > now() - interval '45 seconds') as present,
             (select rp.status from hub.room_presence rp where rp.interview_id = i.id and rp.user_id = a.applicant_user_id) as applicant_status
      from hub.interviews i
      join hub.applications a on a.id = i.application_id
      join hub.applicant_profiles p on p.user_id = a.applicant_user_id
      join hub.tracks t on t.id = i.track_id join hub.departments d on d.id = t.department_id
      where i.chapter_id = hub.chapter() and i.mode = 'online' and i.status in ('scheduled', 'in_progress')
        and i.ends_at > now() - interval '30 minutes'
        and (${manager} or hub.is_assigned(i.id))
      order by i.starts_at
      limit 100`,
    // Submitted applications in the current round: people who asked for an interview come first.
    candidates: manager ? await tx<Candidate[]>`
      select a.id, coalesce(p.preferred_name, p.first_name) || ' ' || p.last_name as applicant,
             (select d.name from hub.application_choices ac join hub.tracks t on t.id = ac.track_id join hub.departments d on d.id = t.department_id
               where ac.application_id = a.id order by ac.rank nulls last, ac.id limit 1) as department,
             (select r.status from hub.interview_requests r where r.application_id = a.id) as request,
             exists (select 1 from hub.interviews i where i.application_id = a.id and i.status in ('scheduled', 'in_progress')) as live
      from hub.applications a
      join hub.applicant_profiles p on p.user_id = a.applicant_user_id
      join hub.cycles c on c.id = a.cycle_id
      where a.chapter_id = hub.chapter() and a.status = 'submitted' and a.stage <> 'decided' and c.status not in ('draft', 'archived')
      order by (select r.status from hub.interview_requests r where r.application_id = a.id) is null, p.first_name, p.last_name
      limit 300` : [],
  }));
  const now = requestNow();
  const roomOpen = (m: Meeting) => now >= m.starts_at.getTime() - 15 * 60_000 && now <= m.ends_at.getTime() + 30 * 60_000;
  const applicantLabel: Record<string, string> = { waiting: "Applicant waiting", admitted: "Applicant admitted", left: "Applicant left", denied: "Applicant removed" };
  const requestLabel: Record<string, string> = { pending: "asked for an interview", approved: "interview approved", declined: "request declined" };

  return (
    <div className="space-y-8">
      <PageHeader title="Meetings" description="Interviews run in the Hub's own video call. They're recorded only if the applicant agrees, and the recording is saved on the interviewer's computer." />

      {manager && (
        <Panel title="Start a meeting" description="Pick an applicant and start now. They're emailed straight away and join from their portal; you're the interviewer.">
          {data.candidates.length === 0 ? <p className="text-ink-3">No submitted applications yet.</p> : (
            <ActionForm action={startMeetingAction} submitLabel="Start meeting">
              <Field label="Applicant" htmlFor="application_id">
                <Select id="application_id" name="application_id">
                  {data.candidates.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.applicant}{c.department ? ` · ${c.department}` : ""}{c.request ? ` · ${requestLabel[c.request] ?? c.request}` : ""}{c.live ? " · meeting already open" : ""}
                    </option>
                  ))}
                </Select>
              </Field>
            </ActionForm>
          )}
        </Panel>
      )}

      {started && <Badge tone="leaf">Meeting started</Badge>}

      <section aria-labelledby="open-meetings" className="space-y-3">
        <h2 id="open-meetings" className="text-lg">Open and upcoming meetings</h2>
        {data.meetings.length === 0 ? (
          <EmptyState title="No meetings yet">Start one above, or they appear here when applicants book a time.</EmptyState>
        ) : (
          <Table caption="Online interviews">
            <thead><tr><th className={th}>When</th><th className={th}>Applicant</th><th className={th}>Department</th><th className={th}>Room</th><th className={th}><span className="sr-only">Open</span></th></tr></thead>
            <tbody>{data.meetings.map((m) => (
              <tr key={m.id}>
                <td className={td}>{formatDateTime(m.starts_at)}{roomOpen(m) && <span className="ml-2"><Badge tone="leaf">Room open</Badge></span>}</td>
                <td className={td}>{m.applicant}</td>
                <td className={td}>{m.department}</td>
                <td className={td}>
                  {m.present} interviewer{m.present === 1 ? "" : "s"} in the room
                  {m.applicant_status && <span className="block text-sm text-ink-3">{applicantLabel[m.applicant_status] ?? m.applicant_status}</span>}
                </td>
                <td className={td}>
                  {m.mine
                    ? <LinkButton href={`/hub/interviews/${m.id}`} variant={roomOpen(m) ? "primary" : "secondary"}>Open meeting room</LinkButton>
                    : <span className="text-sm text-ink-3">Not on this panel</span>}
                </td>
              </tr>
            ))}</tbody>
          </Table>
        )}
      </section>

      <Panel title="How a meeting works">
        <ol className="list-decimal space-y-1 pl-5 text-ink-2">
          <li>Start a meeting above (or open a booked one). On the meeting page, click <strong>Join the room</strong>, then <strong>Start the video call</strong>.</li>
          <li>When the applicant is waiting, click <strong>Admit applicant</strong>. They join the video call from their portal.</li>
          <li>To record, click <strong>Start recording</strong>. It works only if the applicant agreed; everyone sees that it&apos;s recording. When you stop, the video file downloads to your computer.</li>
        </ol>
      </Panel>
    </div>
  );
}
