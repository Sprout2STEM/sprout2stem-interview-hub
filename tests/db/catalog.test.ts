// Database setup checks: these verify the security properties promised in docs/SECURITY.md
// directly from the PostgreSQL catalog rather than trusting the migration text.
import postgres from "postgres";
import { afterAll, describe, expect, inject, it } from "vitest";

const admin = postgres(inject("adminUrl"), { max: 1, onnotice: () => {} });
afterAll(async () => admin.end());

const RUNTIME_ROLES = ["hub_auth_rt", "hub_applicant_rt", "hub_staff_rt", "hub_jobs_rt"];

describe("database catalog security", () => {
  it("enables and forces row-level security on every table in hub and hub_auth", async () => {
    const rows = await admin<{ table: string; rls: boolean; forced: boolean }[]>`
      select n.nspname || '.' || c.relname as table, c.relrowsecurity as rls, c.relforcerowsecurity as forced
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname in ('hub', 'hub_auth') and c.relkind = 'r'`;
    expect(rows.length).toBeGreaterThan(40);
    const unsafe = rows.filter((r) => !r.rls || !r.forced).map((r) => r.table);
    expect(unsafe).toEqual([]);
  });

  it("gives no runtime role superuser, BYPASSRLS, or role-creation rights", async () => {
    const rows = await admin<{ rolname: string; rolsuper: boolean; rolbypassrls: boolean; rolcreaterole: boolean; rolcreatedb: boolean }[]>`
      select rolname, rolsuper, rolbypassrls, rolcreaterole, rolcreatedb from pg_roles where rolname = any(${RUNTIME_ROLES})`;
    expect(rows).toHaveLength(RUNTIME_ROLES.length);
    for (const r of rows) {
      expect({ role: r.rolname, super: r.rolsuper, bypass: r.rolbypassrls, createrole: r.rolcreaterole, createdb: r.rolcreatedb })
        .toEqual({ role: r.rolname, super: false, bypass: false, createrole: false, createdb: false });
    }
  });

  it("makes hub_definer non-login and confines BYPASSRLS to hub_definer and the backup role", async () => {
    const rows = await admin<{ rolname: string; rolcanlogin: boolean }[]>`
      select rolname, rolcanlogin from pg_roles where rolbypassrls and rolname like 'hub_%' order by rolname`;
    expect(rows.map((r) => r.rolname)).toEqual(["hub_backup_ro", "hub_definer"]);
    expect(rows.find((r) => r.rolname === "hub_definer")?.rolcanlogin).toBe(false);
  });

  it("ensures no runtime role owns a table or is a member of a privileged role", async () => {
    const owned = await admin`
      select c.relname from pg_class c join pg_roles r on r.oid = c.relowner
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname in ('hub', 'hub_auth') and r.rolname = any(${RUNTIME_ROLES})`;
    expect(owned).toHaveLength(0);
    const memberships = await admin`
      select m.rolname as member, g.rolname as grp from pg_auth_members am
      join pg_roles m on m.oid = am.member join pg_roles g on g.oid = am.roleid
      where m.rolname = any(${RUNTIME_ROLES})`;
    expect(memberships).toHaveLength(0);
  });

  it("gives the applicant role no privileges at all on evaluation tables", async () => {
    const evaluationTables = [
      "scorecards", "criterion_scores", "scorecard_amendments", "interview_notes", "application_reviews",
      "deliberation_entries", "decision_proposals", "decision_rationales", "decision_changes", "stage_transitions",
      "application_revisions", "role_assignments", "access_grants", "conflict_declarations", "interview_assignments",
      "audit_events", "outbound_emails", "jobs", "release_batches", "availability", "staff_members",
      "deletion_tombstones", "admission_overrides", "attendance_events", "retention_policies", "kits", "rubrics", "questions",
      "open_scorecards", "open_criterion_scores", "open_decisions",
    ];
    const rows = await admin<{ t: string; priv: string }[]>`
      select t, priv from unnest(${evaluationTables}::text[]) t,
        unnest(array['SELECT','INSERT','UPDATE','DELETE']) priv
      where has_table_privilege('hub_applicant_rt', 'hub.' || t, priv)`;
    expect(rows).toEqual([]);
    const columnRows = await admin`
      select table_name, column_name from information_schema.column_privileges
      where grantee = 'hub_applicant_rt' and table_schema = 'hub' and table_name = any(${evaluationTables})`;
    expect(columnRows).toHaveLength(0);
  });

  it("hides the internal stage column of applications from the applicant role", async () => {
    const [row] = await admin<{ stage: boolean; status: boolean }[]>`
      select has_column_privilege('hub_applicant_rt', 'hub.applications', 'stage', 'SELECT') as stage,
             has_column_privilege('hub_applicant_rt', 'hub.applications', 'status', 'SELECT') as status`;
    expect(row).toEqual({ stage: false, status: true });
  });

  it("keeps hub_auth reachable only by the sign-in role (and the backup role)", async () => {
    const rows = await admin<{ role: string }[]>`
      select distinct grantee as role from information_schema.role_table_grants
      where table_schema = 'hub_auth' and grantee like 'hub_%' and grantee <> 'hub_owner'`;
    expect(rows.map((r) => r.role).sort()).toEqual(["hub_auth_rt", "hub_backup_ro", "hub_definer"]);
  });

  it("pins search_path on every SECURITY DEFINER function and grants none of them to PUBLIC", async () => {
    const rows = await admin<{ name: string; config: string[] | null; public_exec: boolean }[]>`
      select p.proname as name, p.proconfig as config,
             has_function_privilege('public', p.oid, 'EXECUTE') as public_exec
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'hub' and p.prosecdef`;
    expect(rows.length).toBeGreaterThan(30);
    expect(rows.filter((r) => !(r.config ?? []).some((c) => c.startsWith("search_path="))).map((r) => r.name)).toEqual([]);
    expect(rows.filter((r) => r.public_exec).map((r) => r.name)).toEqual([]);
  });

  it("does not expose our schemas to the PUBLIC pseudo-role", async () => {
    const rows = await admin`
      select nspname from pg_namespace
      where nspname in ('hub', 'hub_auth', 'hub_meta') and has_schema_privilege('public', oid, 'USAGE')`;
    expect(rows).toHaveLength(0);
  });
});
