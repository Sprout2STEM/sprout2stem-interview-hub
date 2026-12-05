import type { Metadata } from "next";
import { Input, PageHeader, Table, buttonClass, td, th } from "@/components/ui";
import { requireStaff } from "@/lib/auth/viewer";
import { withStaff } from "@/lib/db/context";
import { formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Activity log" };
export const dynamic = "force-dynamic";

export default async function ActivityPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const viewer = await requireStaff({ roles: ["super_admin", "president"] });
  const { q } = await searchParams;
  const filter = q?.trim() ? `${q.trim().toLowerCase()}%` : null;
  const rows = await withStaff(viewer.userId, (tx) =>
    tx<{ id: string; created_at: Date; action: string; actor_kind: string | null; actor: string | null; target_type: string | null; target_id: string | null; metadata: Record<string, unknown> }[]>`
      select e.id::text, e.created_at, e.action, e.actor_kind,
             coalesce((select sm.display_name from hub.staff_members sm where sm.user_id = e.actor_user_id and sm.chapter_id = e.chapter_id),
                      case when e.actor_kind = 'applicant' then 'Applicant' when e.actor_kind = 'system' then 'Scheduled job' else null end) as actor,
             e.target_type, e.target_id, e.metadata
      from hub.audit_events e where e.chapter_id = hub.chapter() ${filter ? tx`and e.action like ${filter}` : tx``}
      order by e.id desc limit 300`);
  return (
    <div className="space-y-5">
      <PageHeader title="Activity log" description="Sensitive actions are recorded here and can't be edited or deleted by anyone using the Hub." />
      <form className="flex max-w-lg gap-2" role="search">
        <label htmlFor="q" className="sr-only">Filter by action</label>
        <Input id="q" name="q" defaultValue={q} placeholder="Filter by action, e.g. decision. or room." />
        <button className={buttonClass("secondary")}>Filter</button>
      </form>
      <Table caption="Activity log">
        <thead><tr><th className={th}>When</th><th className={th}>Who</th><th className={th}>Action</th><th className={th}>Details</th></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.id}>
            <td className={td + " whitespace-nowrap text-sm"}>{formatDateTime(r.created_at)}</td>
            <td className={td}>{r.actor ?? <span className="text-ink-3">—</span>}</td>
            <td className={td}><code className="text-sm">{r.action}</code></td>
            <td className={td + " text-sm text-ink-2"}>{r.target_type && <span>{r.target_type}</span>}{Object.keys(r.metadata ?? {}).length > 0 && <span className="block break-all text-ink-3">{JSON.stringify(r.metadata)}</span>}</td>
          </tr>
        ))}</tbody>
      </Table>
    </div>
  );
}
