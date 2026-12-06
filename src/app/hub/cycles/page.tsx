import type { Metadata } from "next";
import Link from "next/link";
import { addDepartmentAction, setDepartmentActiveAction, updateDepartmentAction } from "./actions";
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
    departments: await tx<{ id: string; name: string; description: string; active: boolean }[]>`select id, name, description, active from hub.departments where chapter_id = hub.chapter() order by name`,
  }));
  const manager = hasRole(viewer, "president", "coordinator");
  const activeDepartments = data.departments.filter((d) => d.active);
  const removedDepartments = data.departments.filter((d) => !d.active);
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
        <ul className="mb-5 divide-y divide-line">{activeDepartments.map((d) => (
          <li key={d.id} className="py-2">
            <span className="font-semibold">{d.name}</span>{d.description && <span className="block text-sm text-ink-3">{d.description}</span>}
            {manager && (
              <details className="mt-1">
                <summary className="cursor-pointer text-sm font-semibold text-sky">Edit {d.name}</summary>
                <div className="mt-3 space-y-3">
                  <ActionForm action={updateDepartmentAction} submitLabel="Save department" variant="secondary" hidden={{ id: d.id }}>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Field label="Name" htmlFor={`dep-name-${d.id}`}><Input id={`dep-name-${d.id}`} name="name" defaultValue={d.name} /></Field>
                      <Field label="Description" htmlFor={`dep-desc-${d.id}`} optional><Input id={`dep-desc-${d.id}`} name="description" defaultValue={d.description} /></Field>
                    </div>
                  </ActionForm>
                  <p className="text-sm text-ink-3">Removing takes {d.name} out of rounds that are being set up or open, so applicants can&apos;t choose it. Past rounds keep it, and you can restore it.</p>
                  <ActionForm action={setDepartmentActiveAction} submitLabel={`Remove ${d.name}`} variant="danger" hidden={{ id: d.id, active: "false" }} />
                </div>
              </details>
            )}
          </li>
        ))}</ul>
        {removedDepartments.length > 0 && (
          <div className="mb-5">
            <h3 className="text-sm font-semibold text-ink-2">Removed departments</h3>
            <ul className="mt-1 divide-y divide-line">{removedDepartments.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="text-ink-3">{d.name}</span>
                {manager && <ActionForm action={setDepartmentActiveAction} submitLabel={`Restore ${d.name}`} variant="quiet" className="contents" hidden={{ id: d.id, active: "true" }} />}
              </li>
            ))}</ul>
          </div>
        )}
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
