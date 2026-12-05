// Real restore test: back up synthetic data, delete an applicant afterwards, restore the backup into a
// separate database, and confirm (1) the data comes back, (2) the backup is encrypted, and (3) the
// deleted applicant does NOT reappear.
import { createHmac } from "node:crypto";
import { generateX25519Identity, identityToRecipient } from "age-encryption";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { createBackup, decryptBackup, restoreBackup } from "../../scripts/lib/backup-lib";
import { runMigrations } from "../../scripts/lib/migrate-lib";
import { as, closeAll } from "../helpers/db";
import { buildScenario, type Scenario } from "../helpers/fixtures";
import { TEST_ROLE_PASSWORDS } from "../setup/constants";

const PEPPER = process.env.TOMBSTONE_PEPPER!;
const hash = (id: string) => createHmac("sha256", PEPPER).update(`subject:${id}`).digest("hex");
let s: Scenario;
let restoreUrl: string;
let restoreAdmin: postgres.Sql;

beforeAll(async () => {
  s = await buildScenario();
  const admin = postgres(inject("adminUrl"), { max: 1, onnotice: () => {} });
  await admin.unsafe("drop database if exists hub_restore_test with (force)");
  await admin.unsafe("create database hub_restore_test encoding 'UTF8' template template0 lc_collate 'C' lc_ctype 'C'");
  await admin.end();
  restoreUrl = inject("adminUrl").replace(/\/hub$/, "/hub_restore_test");
  await runMigrations(restoreUrl);
  restoreAdmin = postgres(restoreUrl, { max: 1, onnotice: () => {} });
});
afterAll(async () => {
  await restoreAdmin?.end();
  await closeAll();
});

describe("encrypted backup and restore", () => {
  it("restores data, keeps the file encrypted, and keeps deleted applicants deleted", async () => {
    const identity = await generateX25519Identity();
    const recipient = await identityToRecipient(identity);
    const backupUrl = `postgres://hub_backup_ro:${TEST_ROLE_PASSWORDS.hub_backup_ro}@127.0.0.1:${inject("dbPort")}/hub`;

    const { ciphertext, manifest } = await createBackup(backupUrl, [recipient]);
    expect(manifest.tables.length).toBeGreaterThan(40);
    const asText = Buffer.from(ciphertext).toString("latin1");
    expect(asText).not.toContain(`applicant2.${s.suffix}@example.test`);
    expect(asText.startsWith("age-encryption.org/v1")).toBe(true);
    await expect(decryptBackup(ciphertext, await generateX25519Identity())).rejects.toThrow();

    // After the backup, applicant 2 asks for deletion and the President completes it.
    await as("hub_applicant_rt", { userId: s.users.applicant2, chapterId: s.chapterA }, (tx) => tx`select hub.request_deletion('test')`);
    const live = postgres(inject("adminUrl"), { max: 1, onnotice: () => {} });
    const [req] = await live<{ id: string }[]>`select id from hub.deletion_requests where subject_user_id = ${s.users.applicant2}`;
    await as("hub_staff_rt", { userId: s.users.president, chapterId: s.chapterA }, (tx) => tx`select hub.execute_deletion(${req!.id}, ${hash(s.users.applicant2)})`);
    const liveTombstones = (await live<{ subject_hash: string }[]>`select subject_hash from hub.deletion_tombstones`).map((r) => r.subject_hash);
    await live.end();
    expect(liveTombstones).toContain(hash(s.users.applicant2));

    // Restore the OLD backup (taken before the deletion), supplying the live tombstone list.
    const summary = await restoreBackup({ adminUrl: restoreUrl, ciphertext, identity, tombstonePepper: PEPPER, extraTombstones: liveTombstones });
    expect(summary.subjectsScrubbed).toBe(1);

    const [a1] = await restoreAdmin`select count(*)::int as n from hub_auth.users where id = ${s.users.applicant1}`;
    expect(a1!.n).toBe(1);
    const [apps] = await restoreAdmin`select count(*)::int as n from hub.applications where id = ${s.apps.app1}`;
    expect(apps!.n).toBe(1);
    const [scores] = await restoreAdmin`select count(*)::int as n from hub.criterion_scores`;
    expect(scores!.n).toBeGreaterThan(0);

    const [gone] = await restoreAdmin`select count(*)::int as n from hub_auth.users where id = ${s.users.applicant2}`;
    expect(gone!.n).toBe(0);
    const [goneApp] = await restoreAdmin`select count(*)::int as n from hub.applications where id = ${s.apps.app2}`;
    expect(goneApp!.n).toBe(0);
    const [goneDecision] = await restoreAdmin`select count(*)::int as n from hub.decisions where id = ${s.decisionApp2}`;
    expect(goneDecision!.n).toBe(0);
    const [audit] = await restoreAdmin`select count(*)::int as n from hub.audit_events where actor_user_id = ${s.users.applicant2} or target_id = ${s.users.applicant2}`;
    expect(audit!.n).toBe(0);

    // Security settings survive: RLS is still forced after a restore.
    const [rls] = await restoreAdmin`select count(*)::int as n from pg_class c join pg_namespace n on n.oid = c.relnamespace
                                     where n.nspname in ('hub', 'hub_auth') and c.relkind = 'r' and not (c.relrowsecurity and c.relforcerowsecurity)`;
    expect(rls!.n).toBe(0);
  });

  it("refuses to restore into a database at a different migration level", async () => {
    const identity = await generateX25519Identity();
    const backupUrl = `postgres://hub_backup_ro:${TEST_ROLE_PASSWORDS.hub_backup_ro}@127.0.0.1:${inject("dbPort")}/hub`;
    const { ciphertext } = await createBackup(backupUrl, [await identityToRecipient(identity)]);
    await restoreAdmin`insert into hub_meta.schema_migrations (name) values ('9999_future.sql')`;
    await expect(restoreBackup({ adminUrl: restoreUrl, ciphertext, identity, tombstonePepper: PEPPER })).rejects.toThrow(/migration/);
    await restoreAdmin`delete from hub_meta.schema_migrations where name = '9999_future.sql'`;
  });
});
