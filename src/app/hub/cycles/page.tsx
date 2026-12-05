import type { Metadata } from "next";
import Link from "next/link";
import { addDepartmentAction } from "./actions";
import { ActionForm } from "@/components/action-form";
import { Badge, EmptyState, Field, Input, LinkButton, PageHeader, Panel, Table, td, th } from "@/components/ui";
import { hasRole, requireStaff } from "@/lib/auth/viewer";
import { withStaff } from "@/lib/db/context";
import { formatDate } from "@/lib/format";

export const metadata: Metadata = { title: "Cycles and forms" };
export const dynamic = "force-dynamic";

export default async function CyclesPage() {
  const viewer = await requireStaff({ roles: ["president", "coordinator", "department_lead"] });
  const data = await withStaff(viewer.userId, async (tx) => ({
    cycles: await tx<{ id: string; name: string; status: string; opens_at: Date | null; closes_at: Date | null; approved_at: Date | null; apps: number }[]>`
      select c.id, c.name, c.status, c.opens_at, c.closes_at, c.approved_at,
             (select count(*)::int from hub.applications a where a.cycle_id = c.id and a.status = 'submitted') as apps
      from hub.cycles c where c.chapter_id = hub.chapter() order by c.created_at desc`,
    departments: await tx<{ id: string; name: string; description: string }[]>`select id, name, description from hub.departments where chapter_id = hub.chapter() and active order by name`,
  }));
  const manager = hasRole(viewer, "president", "coordinator");
  return (
    <div className="space-y-8">
      <PageHeader title="Cycles and forms" description="Each recruitment round has its own departments, application form, interview settings and dates."
        actions={manager && <LinkButton href="/hub/cycles/new">New cycle</LinkButton>} />
      {data.cycles.length === 0 ? <EmptyState title="No cycles yet" action={manager && <LinkButton href="/hub/cycles/new">Create the first cycle</LinkButton>} /> : (
        <Table caption="Cycles">
          <thead><tr><th className={th}>Cycle</th><th className={th}>Status</th><th className={th}>Applications open</th><th className={th}>Submitted</th></tr></thead>
          <tbody>{data.cycles.map((c) => (
            <tr key={c.id}>
              <td className={td}><Link href={`/hub/cycles/${c.id}`} className="font-semibold">{c.name}</Link>{!c.approved_at && <span className="ml-2"><Badge tone="pollen">Needs President approval</Badge></span>}</td>
              <td className={td}><Badge tone={c.status === "open" ? "leaf" : "neutral"}>{c.status}</Badge></td>
              <td className={td}>{formatDate(c.opens_at)} – {formatDate(c.closes_at)}</td>
              <td className={td}>{c.apps}</td>
            </tr>
          ))}</tbody>
        </Table>
      )}
      <Panel title="Departments" description="Departments carry across cycles. Each cycle chooses which departments recruit.">
        <ul className="mb-5 divide-y divide-line">{data.departments.map((d) => <li key={d.id} className="py-2"><span className="font-semibold">{d.name}</span>{d.description && <span className="block text-sm text-ink-3">{d.description}</span>}</li>)}</ul>
        {hasRole(viewer, "super_admin", "president", "coordinator") && (
          <ActionForm action={addDepartmentAction} submitLabel="Add department" variant="secondary">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Name" htmlFor="dep-name"><Input id="dep-name" name="name" /></Field>
              <Field label="Description" htmlFor="dep-desc" optional><Input id="dep-desc" name="description" /></Field>
            </div>
          </ActionForm>
        )}
      </Panel>
    </div>
  );
}
