import type { Metadata } from "next";
import { Badge, EmptyState, LinkButton, PageHeader, Panel, Table, td, th } from "@/components/ui";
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

/**
 * Online interviews, today and coming up. Each one's meeting room is its interview page: the
 * assigned interviewers join the waiting room, start the Hub's video call, and admit the applicant
 * once the round's panel size is present. The President and coordinator see every meeting; others see theirs.
 */
export default async function MeetingsPage() {
  const viewer = await requireStaff();
  const everyone = hasRole(viewer, "president", "coordinator");
  const meetings = await withStaff(viewer.userId, (tx) => tx<Meeting[]>`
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
      and (${everyone} or hub.is_assigned(i.id))
    order by i.starts_at
    limit 100`);
  const now = requestNow();
  const roomOpen = (m: Meeting) => now >= m.starts_at.getTime() - 15 * 60_000 && now <= m.ends_at.getTime() + 30 * 60_000;
  const applicantLabel: Record<string, string> = { waiting: "Applicant waiting", admitted: "Applicant admitted", left: "Applicant left", denied: "Applicant removed" };

  return (
    <div className="space-y-8">
      <PageHeader title="Meetings" description="Online interviews run in the Hub's own video call. Nothing is recorded." />
      <Panel title="How a meeting works">
        <ol className="list-decimal space-y-1 pl-5 text-ink-2">
          <li>The room opens 15 minutes before the interview. The assigned interviewers open it and click <strong>Join the room</strong>.</li>
          <li>Click <strong>Start the video call</strong> to see and hear each other.</li>
          <li>When the applicant is waiting and enough interviewers are in (the round&apos;s <em>interviewers per panel</em>), click <strong>Admit applicant</strong>. They then join the video call from their portal.</li>
        </ol>
      </Panel>
      {meetings.length === 0 ? (
        <EmptyState title="No online interviews coming up">They appear here once applicants book a time.</EmptyState>
      ) : (
        <Table caption="Online interviews">
          <thead><tr><th className={th}>When</th><th className={th}>Applicant</th><th className={th}>Department</th><th className={th}>Room</th><th className={th}><span className="sr-only">Open</span></th></tr></thead>
          <tbody>{meetings.map((m) => (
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
    </div>
  );
}
