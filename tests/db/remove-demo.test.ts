// Going from the demonstration to a real setup: the full synthetic seed goes into its own database,
// then removeDemoData must take out every invented person and their data, keep the organization's
// setup and real accounts, leave the demo round as an unapproved draft, and refuse in real-data mode.
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { runMigrations } from "../../scripts/lib/migrate-lib";
import { removeDemoData } from "../../scripts/lib/remove-demo";

let url: string;
let db: postgres.Sql;
let tmp: string;
const RESERVED = String.raw`split_part(email, '@', 2) ~* '(\.(test|example|invalid|localhost)$|(^|\.)example\.(com|net|org)$)'`;
const count = async (sqlText: string) => Number((await db.unsafe(sqlText))[0]!.n);

beforeAll(async () => {
  const admin = postgres(inject("adminUrl"), { max: 1, onnotice: () => {} });
  await admin.unsafe("drop database if exists hub_demo_removal with (force)");
  await admin.unsafe("create database hub_demo_removal encoding 'UTF8' template template0 lc_collate 'C' lc_ctype 'C'");
  await admin.end();
  url = inject("adminUrl").replace(/\/hub$/, "/hub_demo_removal");
  await runMigrations(url);

  tmp = mkdtempSync(path.join(os.tmpdir(), "hub-demo-removal-"));
  const tsx = path.join(process.cwd(), "node_modules", "tsx", "dist", "cli.mjs");
  const seeded = spawnSync(process.execPath, [tsx, "--conditions=react-server", "scripts/seed.ts"], {
    env: { ...process.env, DATABASE_URL_ADMIN: url, APP_ENV: "development", SEED_ACCOUNTS_FILE: path.join(tmp, "accounts.txt") },
    encoding: "utf8",
    timeout: 120_000,
  });
  if (seeded.status !== 0) throw new Error(`seed failed: ${seeded.stderr || seeded.stdout}`);

  db = postgres(url, { max: 1, onnotice: () => {} });
  // A real officer who set up the Hub before launch, and a real visitor who made an account but never applied.
  const [chapter] = await db<{ id: string }[]>`select id from hub.chapters limit 1`;
  const [officer] = await db<{ id: string }[]>`insert into hub_auth.users (email) values ('officer@sprout-club.org') returning id`;
  const [sm] = await db<{ id: string }[]>`insert into hub.staff_members (chapter_id, user_id, display_name, email)
                                          values (${chapter!.id}, ${officer!.id}, 'Real Officer', 'officer@sprout-club.org') returning id`;
  await db`insert into hub.role_assignments (chapter_id, staff_member_id, role) values (${chapter!.id}, ${sm!.id}, 'president')`;
  await db`insert into hub_auth.users (email) values ('visitor@gmail.com')`;
}, 180_000);

afterAll(async () => {
  await db?.end();
  if (tmp) rmSync(tmp, { recursive: true, force: true });
});

describe("removing the demonstration data", () => {
  it("a dry run reports what it would remove and changes nothing", async () => {
    const before = await count(`select count(*) as n from hub_auth.users`);
    const r = await removeDemoData(db, { apply: false });
    expect(r.applied).toBe(false);
    expect(r.people).toBeGreaterThan(5);
    expect(r.applications).toBeGreaterThan(0);
    expect(r.interviews).toBeGreaterThan(0);
    expect(r.scorecards).toBeGreaterThan(0);
    expect(r.kept).toBe(2);
    expect(await count(`select count(*) as n from hub_auth.users`)).toBe(before);
    expect(await count(`select count(*) as n from hub.cycles where status = 'open'`)).toBe(1);
  });

  it("removes every invented person and their data, and keeps the setup and real accounts", async () => {
    const setupBefore = await db<{ d: number; k: number; r: number; q: number; f: number; n: number; p: number }[]>`
      select (select count(*) from hub.departments)::int as d, (select count(*) from hub.kits)::int as k,
             (select count(*) from hub.rubrics)::int as r, (select count(*) from hub.questions)::int as q,
             (select count(*) from hub.form_questions)::int as f, (select count(*) from hub.privacy_notices)::int as n,
             (select count(*) from hub.retention_policies)::int as p`;

    const r = await removeDemoData(db, { apply: true, supportContact: "team@sprout-club.org" });
    expect(r.applied).toBe(true);
    expect(r.cyclesReset).toEqual(["Spring 2027 recruitment"]);

    expect(await count(`select count(*) as n from hub_auth.users where ${RESERVED}`)).toBe(0);
    for (const table of ["applications", "applicant_profiles", "guardian_contacts", "applicant_accommodations", "interviews",
      "interview_assignments", "scorecards", "criterion_scores", "interview_notes", "decisions", "interview_requests",
      "availability", "interview_slots", "notifications", "device_checks", "consent_records"]) {
      expect(await count(`select count(*) as n from hub.${table}`), table).toBe(0);
    }
    expect(await count(`select count(*) as n from hub.outbound_emails where ${RESERVED.replace(/email/g, "to_email")}`)).toBe(0);
    expect(await count(`select count(*) as n from hub_auth.sessions`)).toBe(0);
    expect(await count(`select count(*) as n from hub_auth.totp_factors`)).toBe(0);

    // Real accounts and the organization's setup are untouched.
    expect(await count(`select count(*) as n from hub_auth.users where email in ('officer@sprout-club.org', 'visitor@gmail.com')`)).toBe(2);
    expect(await count(`select count(*) as n from hub.role_assignments ra join hub.staff_members sm on sm.id = ra.staff_member_id
                        where sm.email = 'officer@sprout-club.org' and ra.role = 'president'`)).toBe(1);
    const [after] = await db<{ d: number; k: number; r: number; q: number; f: number; n: number; p: number }[]>`
      select (select count(*) from hub.departments)::int as d, (select count(*) from hub.kits)::int as k,
             (select count(*) from hub.rubrics)::int as r, (select count(*) from hub.questions)::int as q,
             (select count(*) from hub.form_questions)::int as f, (select count(*) from hub.privacy_notices)::int as n,
             (select count(*) from hub.retention_policies)::int as p`;
    expect(after).toEqual(setupBefore[0]);

    // The round is now an unapproved draft, so it can't take applications until the team approves and opens it.
    const [cycle] = await db<{ name: string; slug: string; status: string; approved_at: Date | null }[]>`select name, slug, status, approved_at from hub.cycles`;
    expect(cycle).toEqual({ name: "Spring 2027 recruitment", slug: "spring-2027", status: "draft", approved_at: null });
    const [contact] = await db<{ v: string }[]>`select value #>> '{}' as v from hub.platform_settings where key = 'support_contact'`;
    expect(contact!.v).toBe("team@sprout-club.org");

    // The activity log is kept, records the cleanup, and no longer points at removed people.
    expect(await count(`select count(*) as n from hub.audit_events where action = 'demo.data_removed'`)).toBe(1);
    expect(await count(`select count(*) as n from hub.audit_events a where a.actor_user_id is not null
                        and not exists (select 1 from hub_auth.users u where u.id = a.actor_user_id)`)).toBe(0);

    // Running it again finds nothing more to remove.
    const again = await removeDemoData(db, { apply: true });
    expect(again.people).toBe(0);
    expect(again.applications).toBe(0);
  });

  it("refuses once the Hub is in real-data mode", async () => {
    await db`update hub.platform_settings set value = '"real"' where key = 'data_mode'`;
    await expect(removeDemoData(db, { apply: false })).rejects.toThrow(/real-data mode/);
    await db`update hub.platform_settings set value = '"synthetic"' where key = 'data_mode'`;
  });
});
