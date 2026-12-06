import type { Metadata } from "next";
import { deactivateMemberAction, grantAccessAction, inviteMemberAction, resetMfaAction, revokeAccessAction, revokeRoleAction } from "../actions";
import { ActionForm } from "@/components/action-form";
import { Badge, Field, Input, PageHeader, Panel, Select, Table, td, th } from "@/components/ui";
import { hasRole, requireStaff, roleLabel, type Role } from "@/lib/auth/viewer";
import { withStaff } from "@/lib/db/context";
import { formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Members and roles" };
export const dynamic = "force-dynamic";

export default async function MembersPage() {
  const viewer = await requireStaff({ roles: ["super_admin", "president", "coordinator"] });
  const d = await withStaff(viewer.userId, async (tx) => ({
    members: await tx<{ id: string; display_name: string; email: string; status: string; roles: { id: string; role: Role; department: string | null }[] }[]>`
      select sm.id, sm.display_name, sm.email, sm.status,
             coalesce((select json_agg(json_build_object('id', ra.id, 'role', ra.role, 'department', dep.name) order by ra.role)
                       from hub.role_assignments ra left join hub.departments dep on dep.id = ra.department_id
                       where ra.staff_member_id = sm.id and ra.revoked_at is null), '[]') as roles
      from hub.staff_members sm where sm.chapter_id = hub.chapter() order by sm.status, sm.display_name`,
    departments: await tx<{ id: string; name: string }[]>`select id, name from hub.departments where chapter_id = hub.chapter() and active order by name`,
    cycles: await tx<{ id: string; name: string }[]>`select id, name from hub.cycles where chapter_id = hub.chapter() order by created_at desc`,
    grants: await tx<{ id: string; who: string; scope: string; cycle: string | null; reason: string; expires_at: Date }[]>`
      select g.id, sm.display_name as who, g.scope, c.name as cycle, g.reason, g.expires_at from hub.access_grants g
      join hub.staff_members sm on sm.id = g.staff_member_id left join hub.cycles c on c.id = g.cycle_id
      where g.chapter_id = hub.chapter() and g.revoked_at is null and g.expires_at > now() order by g.created_at desc`,
  }));
  const roleOptions: Role[] = hasRole(viewer, "super_admin") ? ["interviewer", "department_lead", "coordinator", "president", "super_admin"]
    : hasRole(viewer, "president") ? ["interviewer", "department_lead", "coordinator", "president"] : ["interviewer"];
  const coordinators = d.members.filter((m) => m.status === "active" && m.roles.some((r) => r.role === "coordinator"));

  return (
    <div className="space-y-6">
      <PageHeader title="Members and roles" description="Roles decide what each person can see. The database enforces every role, so removing a role takes effect immediately." />
      <Table caption="Staff members">
        <thead><tr><th className={th}>Name</th><th className={th}>Roles</th><th className={th}>Status</th><th className={th}><span className="sr-only">Actions</span></th></tr></thead>
        <tbody>{d.members.map((m) => (
          <tr key={m.id}>
            <td className={td}><span className="font-semibold">{m.display_name}</span><span className="block text-sm text-ink-3">{m.email}</span></td>
            <td className={td}>
              <ul className="space-y-1">{m.roles.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center gap-2">
                  <Badge tone={r.role === "interviewer" ? "neutral" : "sky"}>{roleLabel(r.role)}{r.department ? ` · ${r.department}` : ""}</Badge>
                  {(hasRole(viewer, "super_admin") || (hasRole(viewer, "president") && r.role !== "super_admin") || r.role === "interviewer") && m.id !== viewer.staff.staffMemberId &&
                    <ActionForm action={revokeRoleAction} submitLabel="Remove" variant="quiet" className="contents" hidden={{ id: r.id }} />}
                </li>
              ))}</ul>
            </td>
            <td className={td}><Badge tone={m.status === "active" ? "leaf" : "neutral"}>{m.status}</Badge></td>
            <td className={td}>{hasRole(viewer, "super_admin", "president") && m.status === "active" && m.id !== viewer.staff.staffMemberId && (
              <div className="flex flex-wrap gap-2">
                <ActionForm action={resetMfaAction} submitLabel="Reset authenticator" variant="quiet" className="contents" hidden={{ id: m.id }} />
                <ActionForm action={deactivateMemberAction} submitLabel="Deactivate" variant="quiet" className="contents" hidden={{ id: m.id }} />
              </div>
            )}</td>
          </tr>
        ))}</tbody>
      </Table>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Add a member or role" description="They sign in with this email. Leadership roles must set up an authenticator on first sign-in.">
          <ActionForm action={inviteMemberAction} submitLabel="Add">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Name" htmlFor="display_name"><Input id="display_name" name="display_name" /></Field>
              <Field label="Email" htmlFor="m-email"><Input id="m-email" name="email" type="email" /></Field>
              <Field label="Role" htmlFor="role"><Select id="role" name="role">{roleOptions.map((r) => <option key={r} value={r}>{roleLabel(r)}</option>)}</Select></Field>
              <Field label="Department" htmlFor="m-dep" hint="Interviewers and department leads"><Select id="m-dep" name="department_id"><option value="">Any department</option>{d.departments.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select></Field>
            </div>
          </ActionForm>
        </Panel>

        {hasRole(viewer, "president", "super_admin") && (
          <Panel title="Temporary access" description="Coordinators see no scores by default. Grants are scoped, time-limited and logged.">
            {d.grants.length > 0 && (
              <ul className="mb-5 space-y-2">{d.grants.map((g) => (
                <li key={g.id} className="flex flex-wrap items-start justify-between gap-2 rounded-[var(--radius-control)] border border-line p-3">
                  <div><p className="font-semibold">{g.who} · {g.scope === "break_glass" ? "Emergency access" : `Evaluations${g.cycle ? ` (${g.cycle})` : ""}`}</p>
                    <p className="text-sm text-ink-3">Until {formatDateTime(g.expires_at)} · {g.reason}</p></div>
                  <ActionForm action={revokeAccessAction} submitLabel="Revoke" variant="quiet" className="contents" hidden={{ id: g.id }} />
                </li>
              ))}</ul>
            )}
            {hasRole(viewer, "president") && coordinators.length > 0 && (
              <ActionForm action={grantAccessAction} submitLabel="Grant evaluation access" variant="secondary" hidden={{ scope: "evaluations" }}>
                <div className="grid gap-3 sm:grid-cols-3">
                  <Field label="Coordinator" htmlFor="g-staff"><Select id="g-staff" name="staff_member_id">{coordinators.map((c) => <option key={c.id} value={c.id}>{c.display_name}</option>)}</Select></Field>
                  <Field label="Cycle" htmlFor="g-cycle"><Select id="g-cycle" name="cycle_id">{d.cycles.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
                  <Field label="For (hours)" htmlFor="g-hours"><Input id="g-hours" name="hours" type="number" min={1} max={2880} defaultValue={336} /></Field>
                </div>
                <Field label="Reason" htmlFor="g-reason"><Input id="g-reason" name="reason" placeholder="Facilitating deliberation for this cycle" /></Field>
              </ActionForm>
            )}
            {hasRole(viewer, "super_admin") && (
              <div className="mt-5 border-t border-line pt-4">
                <ActionForm action={grantAccessAction} submitLabel="Open emergency access (2 hours)" variant="danger" hidden={{ scope: "break_glass", staff_member_id: viewer.staff.staffMemberId, hours: "2" }}>
                  <Field label="Emergency reason" htmlFor="bg-reason" hint="Only for technical support or a security incident. The President is notified."><Input id="bg-reason" name="reason" /></Field>
                </ActionForm>
              </div>
            )}
          </Panel>
        )}
      </div>
    </div>
  );
}
