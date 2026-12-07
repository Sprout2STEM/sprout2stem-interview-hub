import type { Metadata } from "next";
import Link from "next/link";
import { addAvailabilityAction, addLocationAction, cancelSlotAction, generateSlotsAction, removeAvailabilityAction } from "./actions";
import { ActionForm } from "@/components/action-form";
import { Badge, Checkbox, EmptyState, Field, Input, PageHeader, Panel, Select, Table, td, th } from "@/components/ui";
import { hasRole, requireStaff } from "@/lib/auth/viewer";
import { withStaff } from "@/lib/db/context";
import { formatDateTime, formatTime } from "@/lib/format";

export const metadata: Metadata = { title: "Scheduling" };
export const dynamic = "force-dynamic";

export default async function SchedulingPage() {
  const viewer = await requireStaff();
  const manager = hasRole(viewer, "president", "coordinator", "department_lead");
  const interviewer = hasRole(viewer, "interviewer", "department_lead");
  const data = await withStaff(viewer.userId, async (tx) => {
    const [cycle] = await tx<{ id: string; name: string; interview_minutes: number; min_interviewers: number }[]>`
      select id, name, interview_minutes, min_interviewers from hub.cycles where chapter_id = hub.chapter() and status not in ('draft', 'archived') order by created_at desc limit 1`;
    const [chapter] = await tx<{ timezone: string }[]>`select timezone from hub.chapters where id = hub.chapter()`;
    if (!cycle) return { cycle: null, tz: chapter!.timezone } as const;
    const mine = await tx<{ id: string; starts_at: Date; ends_at: Date; mode: string }[]>`
      select id, starts_at, ends_at, mode from hub.availability where staff_member_id = hub.my_staff_id() and cycle_id = ${cycle.id} and ends_at > now() order by starts_at`;
    const tracks = manager ? await tx<{ id: string; department: string }[]>`
      select t.id, d.name as department from hub.tracks t join hub.departments d on d.id = t.department_id
      where t.cycle_id = ${cycle.id} and t.status = 'active' and hub.can_edit_material(t.department_id) order by d.name` : [];
    const locations = await tx<{ id: string; name: string; details: string }[]>`select id, name, details from hub.locations where chapter_id = hub.chapter() and active order by name`;
    const slots = manager ? await tx<{ id: string; starts_at: Date; mode: string; status: string; department: string; location: string | null }[]>`
      select s.id, s.starts_at, s.mode, s.status, d.name as department, l.name as location
      from hub.interview_slots s join hub.tracks t on t.id = s.track_id join hub.departments d on d.id = t.department_id
      left join hub.locations l on l.id = s.location_id
      where s.cycle_id = ${cycle.id} and s.starts_at > now() and s.status in ('open', 'booked') order by s.starts_at limit 60` : [];
    const interviews = manager ? await tx<{ id: string; starts_at: Date; mode: string; status: string; applicant: string; department: string; panel: string[] }[]>`
      select i.id, i.starts_at, i.mode, i.status, coalesce(p.preferred_name, p.first_name) || ' ' || p.last_name as applicant, d.name as department,
             coalesce((select array_agg(sm.display_name order by ia.role) from hub.interview_assignments ia join hub.staff_members sm on sm.id = ia.staff_member_id where ia.interview_id = i.id), '{}') as panel
      from hub.interviews i join hub.applications a on a.id = i.application_id join hub.applicant_profiles p on p.user_id = a.applicant_user_id
      join hub.tracks t on t.id = i.track_id join hub.departments d on d.id = t.department_id
      where i.cycle_id = ${cycle.id} and i.status in ('scheduled', 'in_progress') order by i.starts_at` : [];
    const workload = manager ? await tx<{ name: string; upcoming: number; total: number }[]>`
      select sm.display_name as name,
             count(*) filter (where i.status in ('scheduled', 'in_progress'))::int as upcoming,
             count(*) filter (where i.status <> 'cancelled')::int as total
      from hub.staff_members sm
      left join hub.interview_assignments ia on ia.staff_member_id = sm.id
      left join hub.interviews i on i.id = ia.interview_id and i.cycle_id = ${cycle.id}
      where sm.chapter_id = hub.chapter() and sm.status = 'active'
        and exists (select 1 from hub.role_assignments ra where ra.staff_member_id = sm.id and ra.role in ('interviewer', 'department_lead') and ra.revoked_at is null)
      group by sm.display_name order by upcoming desc, sm.display_name` : [];
    return { cycle, tz: chapter!.timezone, mine, tracks, locations, slots, interviews, workload } as const;
  });

  if (!data.cycle) return <div><PageHeader title="Scheduling" /><EmptyState title="No active recruitment cycle">Open a cycle before scheduling interviews.</EmptyState></div>;
  const { cycle, tz } = data;

  return (
    <div className="space-y-8">
      <PageHeader title="Scheduling" description={`${cycle.name} · ${cycle.interview_minutes}-minute interviews · ${cycle.min_interviewers} interviewer${cycle.min_interviewers === 1 ? "" : "s"} per panel · times in ${tz.replace("_", " ")}`} />

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="My availability" description={`Add the times you can interview. Slots can only be created where ${cycle.min_interviewers === 1 ? "an interviewer is" : `${cycle.min_interviewers} interviewers are`} available.`}>
          {data.mine.length === 0 ? <p className="mb-4 text-ink-3">You haven&apos;t added any availability yet.</p> : (
            <ul className="mb-5 divide-y divide-line">
              {data.mine.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-3 py-2">
                  <span>{formatDateTime(a.starts_at, tz).replace(/ [A-Z]{2,4}$/, "")} – {formatTime(a.ends_at, tz)} <span className="text-sm text-ink-3">{a.mode === "either" ? "online or in person" : a.mode.replace("_", " ")}</span></span>
                  <ActionForm action={removeAvailabilityAction} submitLabel="Remove" variant="quiet" className="contents" hidden={{ id: a.id }} />
                </li>
              ))}
            </ul>
          )}
          <ActionForm action={addAvailabilityAction} submitLabel="Add availability" variant="secondary" hidden={{ cycle_id: cycle.id }}>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Date" htmlFor="date"><Input id="date" name="date" type="date" required /></Field>
              <Field label="From" htmlFor="start"><Input id="start" name="start" type="time" required /></Field>
              <Field label="To" htmlFor="end"><Input id="end" name="end" type="time" required /></Field>
            </div>
            <Field label="Format" htmlFor="mode">
              <Select id="mode" name="mode" defaultValue="either"><option value="either">Online or in person</option><option value="online">Online only</option><option value="in_person">In person only</option></Select>
            </Field>
          </ActionForm>
        </Panel>

        {manager && (
          <Panel title="Create bookable slots" description="Creates interview times on each day between the first and last day, within the hours you choose. Panels are assigned automatically when an applicant books, skipping anyone with a conflict of interest.">
            {data.tracks.length === 0 ? <p className="text-ink-3">No departments you manage are recruiting.</p> : (
              <ActionForm action={generateSlotsAction} submitLabel="Create slots">
                <Field label="Department" htmlFor="track_id" hint="Applicants are offered times in their first-choice department.">
                  <Select id="track_id" name="track_id" defaultValue="all">
                    {data.tracks.length > 1 && <option value="all">All departments</option>}
                    {data.tracks.map((t) => <option key={t.id} value={t.id}>{t.department}</option>)}
                  </Select>
                </Field>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="First day" htmlFor="first_day"><Input id="first_day" name="first_day" type="date" required /></Field>
                  <Field label="Last day" htmlFor="last_day" optional><Input id="last_day" name="last_day" type="date" /></Field>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Each day from" htmlFor="slot-start"><Input id="slot-start" name="start" type="time" required /></Field>
                  <Field label="Each day until" htmlFor="slot-end"><Input id="slot-end" name="end" type="time" required /></Field>
                </div>
                <div className="grid gap-3 sm:grid-cols-3">
                  <Field label="Format" htmlFor="slot-mode"><Select id="slot-mode" name="mode"><option value="online">Online</option><option value="in_person">In person</option></Select></Field>
                  <Field label="Location" htmlFor="location_id" hint="In person only"><Select id="location_id" name="location_id"><option value="">—</option>{data.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Select></Field>
                  <Field label="Break (min)" htmlFor="buffer"><Input id="buffer" name="buffer" type="number" min={0} max={60} defaultValue={10} /></Field>
                </div>
                {interviewer && (
                  <Checkbox name="add_me" defaultChecked label="Add me as available for these times"
                    hint="Saves you adding the same times under My availability first. You're then booked as the interviewer for these slots." />
                )}
              </ActionForm>
            )}
          </Panel>
        )}
      </div>

      {manager && (
        <>
          <section aria-labelledby="booked">
            <h2 id="booked" className="mb-3 text-lg">Booked interviews</h2>
            {data.interviews.length === 0 ? <EmptyState title="No interviews booked yet">Invite applicants to interview from their applicant page; they choose from the open slots.</EmptyState> : (
              <Table caption="Booked interviews">
                <thead><tr><th className={th}>When</th><th className={th}>Applicant</th><th className={th}>Department</th><th className={th}>Panel</th><th className={th}>Format</th></tr></thead>
                <tbody>{data.interviews.map((i) => (
                  <tr key={i.id}>
                    <td className={td}><Link href={`/hub/interviews/${i.id}`} className="font-semibold">{formatDateTime(i.starts_at, tz)}</Link></td>
                    <td className={td}>{i.applicant}</td><td className={td}>{i.department}</td><td className={td}>{i.panel.join(", ")}</td>
                    <td className={td}>{i.mode === "online" ? "Online" : "In person"}</td>
                  </tr>
                ))}</tbody>
              </Table>
            )}
          </section>

          <div className="grid gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
            <Panel title="Upcoming slots">
              {data.slots.length === 0 ? <p className="text-ink-3">No upcoming slots.</p> : (
                <ul className="divide-y divide-line">
                  {data.slots.map((s) => (
                    <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <span>{formatDateTime(s.starts_at, tz)} · {s.department} · {s.mode === "online" ? "Online" : s.location}</span>
                      {s.status === "booked" ? <Badge tone="leaf">Booked</Badge> : <ActionForm action={cancelSlotAction} submitLabel="Remove" variant="quiet" className="contents" hidden={{ id: s.id }} />}
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
            <div className="space-y-6">
              <Panel title="Interviewer workload" description="Balance assignments so no one interviews far more than others.">
                <ul className="space-y-1">{data.workload.map((w) => <li key={w.name} className="flex justify-between gap-3"><span>{w.name}</span><span className="text-ink-2">{w.upcoming} upcoming · {w.total} total</span></li>)}</ul>
              </Panel>
              {hasRole(viewer, "president", "coordinator") && (
                <Panel title="In-person locations">
                  <ul className="mb-4 space-y-1">{data.locations.map((l) => <li key={l.id}><span className="font-semibold">{l.name}</span>{l.details && <span className="block text-sm text-ink-3">{l.details}</span>}</li>)}</ul>
                  <ActionForm action={addLocationAction} submitLabel="Add location" variant="secondary">
                    <Field label="Name" htmlFor="loc-name"><Input id="loc-name" name="name" /></Field>
                    <Field label="Directions" htmlFor="loc-details" optional><Input id="loc-details" name="details" /></Field>
                  </ActionForm>
                </Panel>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
