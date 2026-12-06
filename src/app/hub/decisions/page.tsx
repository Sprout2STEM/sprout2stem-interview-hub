import type { Metadata } from "next";
import Link from "next/link";
import { releaseNowAction, scheduleReleaseAction } from "../deliberation/actions";
import { ActionForm } from "@/components/action-form";
import { Badge, EmptyState, Field, Input, PageHeader, Panel, Table, td, th } from "@/components/ui";
import { hasRole, requireStaff } from "@/lib/auth/viewer";
import { withStaff } from "@/lib/db/context";
import { formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Decisions" };
export const dynamic = "force-dynamic";

export default async function DecisionsPage() {
  const viewer = await requireStaff({ roles: ["president", "coordinator"] });
  const data = await withStaff(viewer.userId, async (tx) => {
    const [cycle] = await tx<{ id: string; name: string; decision_release_at: Date | null }[]>`
      select id, name, decision_release_at from hub.cycles where chapter_id = hub.chapter() and status <> 'draft' order by created_at desc limit 1`;
    if (!cycle) return null;
    const rows = await tx<{ id: string; application_id: string; applicant: string; outcome: string; department: string | null; waitlist_rank: number | null; released_at: Date | null; offer: string | null; respond_by: Date | null }[]>`
      select d.id, d.application_id, coalesce(p.preferred_name, p.first_name) || ' ' || p.last_name as applicant, d.outcome, dep.name as department,
             d.waitlist_rank, d.released_at, o.response as offer, o.respond_by
      from hub.decisions d join hub.applications a on a.id = d.application_id join hub.applicant_profiles p on p.user_id = a.applicant_user_id
      left join hub.tracks t on t.id = d.track_id left join hub.departments dep on dep.id = t.department_id
      left join hub.offers o on o.decision_id = d.id
      where d.cycle_id = ${cycle.id} order by d.outcome, d.waitlist_rank nulls last, p.last_name`;
    const batches = await tx<{ id: string; scheduled_for: Date; status: string; released_at: Date | null; n: number }[]>`
      select b.id, b.scheduled_for, b.status, b.released_at, (select count(*)::int from hub.decisions d where d.release_batch_id = b.id) as n
      from hub.release_batches b where b.cycle_id = ${cycle.id} order by b.created_at desc`;
    const undecided = (await tx<{ n: number }[]>`select count(*)::int as n from hub.applications where cycle_id = ${cycle.id} and status = 'submitted' and stage <> 'decided'`)[0]?.n ?? 0;
    return { cycle, rows, batches, undecided };
  });
  if (!data) return <div><PageHeader title="Decisions" /><EmptyState title="No active cycle" /></div>;
  const president = hasRole(viewer, "president");
  const unreleased = data.rows.filter((r) => !r.released_at).length;
  const counts = { accept: 0, waitlist: 0, decline: 0 } as Record<string, number>;
  data.rows.forEach((r) => (counts[r.outcome] = (counts[r.outcome] ?? 0) + 1));

  return (
    <div className="space-y-6">
      <PageHeader title="Decisions" description={`${data.cycle.name}. Decisions are released to every applicant at the same time.`} />
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[["Accepted", counts.accept], ["Waitlisted", counts.waitlist], ["Declined", counts.decline], ["Still undecided", data.undecided]].map(([k, v]) => (
          <div key={k as string} className="rounded-[var(--radius-panel)] border border-line bg-surface px-4 py-3"><dt className="text-sm text-ink-3">{k}</dt><dd className="text-2xl font-bold">{v}</dd></div>
        ))}
      </dl>

      {president && (
        <Panel title="Release decisions" description={unreleased ? `${unreleased} finalized ${unreleased === 1 ? "decision is" : "decisions are"} waiting to be released.` : data.rows.length ? "Every finalized decision has been released." : "No decisions are finalized yet."}>
          {data.undecided > 0 && <p className="mb-3 text-ink-2">{data.undecided} applicants don&apos;t have a final decision yet. They won&apos;t be included in this release.</p>}
          {unreleased > 0 && (
            <ActionForm action={scheduleReleaseAction} submitLabel="Schedule release" hidden={{ cycle_id: data.cycle.id }}>
              <Field label="Release at" htmlFor="at" hint="Announce this time to applicants in advance."><Input id="at" name="at" type="datetime-local" required className="max-w-64" /></Field>
            </ActionForm>
          )}
          {data.batches.length > 0 && (
            <ul className="mt-5 divide-y divide-line">
              {data.batches.map((b) => (
                <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>{b.n} decisions · {b.status === "released" ? `released ${formatDateTime(b.released_at)}` : `scheduled for ${formatDateTime(b.scheduled_for)}`}</span>
                  {b.status === "scheduled" && <ActionForm action={releaseNowAction} submitLabel="Release now" variant="secondary" className="contents" hidden={{ batch_id: b.id }} />}
                </li>
              ))}
            </ul>
          )}
        </Panel>
      )}

      {data.rows.length === 0 ? <EmptyState title="No decisions yet">The President finalizes decisions from the Deliberation page.</EmptyState> : (
        <Table caption="Decisions">
          <thead><tr><th className={th}>Applicant</th><th className={th}>Outcome</th><th className={th}>Department</th><th className={th}>Released</th><th className={th}>Offer</th></tr></thead>
          <tbody>{data.rows.map((r) => (
            <tr key={r.id}>
              <td className={td}><Link href={`/hub/deliberation/${r.application_id}`} className="font-semibold">{r.applicant}</Link></td>
              <td className={td}><Badge tone={r.outcome === "accept" ? "leaf" : r.outcome === "waitlist" ? "pollen" : "neutral"}>{r.outcome}{r.waitlist_rank ? ` #${r.waitlist_rank}` : ""}</Badge></td>
              <td className={td}>{r.department ?? "—"}</td>
              <td className={td}>{r.released_at ? formatDateTime(r.released_at) : <span className="text-ink-3">Not yet</span>}</td>
              <td className={td}>{r.offer ? <>{r.offer}{r.offer === "pending" && r.respond_by && <span className="block text-sm text-ink-3">by {formatDateTime(r.respond_by)}</span>}</> : "—"}</td>
            </tr>
          ))}</tbody>
        </Table>
      )}
    </div>
  );
}
