// Field-key rotation against the real test database.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inject } from "vitest";
import { rotateFieldKey } from "../../scripts/lib/rotate-lib";
import { decryptWithKey, encryptWithKey } from "../../src/lib/crypto";
import { admin, closeAll } from "../helpers/db";
import { buildScenario, type Scenario } from "../helpers/fixtures";

const OLD = Buffer.alloc(32, 7); // the test suite's FIELD_ENCRYPTION_KEY (tests/setup/env.ts)
const NEW = Buffer.alloc(32, 9);
let s: Scenario;

beforeAll(async () => {
  s = await buildScenario();
  await admin()`update hub.guardian_contacts set name_enc = ${encryptWithKey(OLD, "Pat Example")}, email_enc = ${encryptWithKey(OLD, "pat@demo.sprout2stem.test")}
                where applicant_user_id = ${s.users.applicant1}`;
});
afterAll(async () => {
  // Put every value back on the suite's key so other test files are unaffected.
  await rotateFieldKey({ adminUrl: inject("adminUrl"), currentKey: OLD, previousKey: NEW, onUnreadable: "skip" });
  await closeAll();
});

const guardianName = async () => (await admin()<{ name_enc: string }[]>`select name_enc from hub.guardian_contacts where applicant_user_id = ${s.users.applicant1}`)[0]!.name_enc;

describe("field encryption key rotation", () => {
  it("changes nothing if any value can't be read with either key", async () => {
    // The shared fixtures contain placeholder values like 'enc:name' that aren't real ciphertext.
    const before = await guardianName();
    await expect(rotateFieldKey({ adminUrl: inject("adminUrl"), currentKey: NEW, previousKey: OLD })).rejects.toThrow(/can't be read with either key; nothing was changed/);
    expect(await guardianName()).toBe(before);
  });

  it("reports without saving in a dry run", async () => {
    const before = await guardianName();
    const r = await rotateFieldKey({ adminUrl: inject("adminUrl"), currentKey: NEW, previousKey: OLD, onUnreadable: "skip", dryRun: true });
    expect(r.rotated).toBeGreaterThanOrEqual(2);
    expect(await guardianName()).toBe(before);
  });

  it("re-encrypts values with the new key, and a second run changes nothing", async () => {
    const r = await rotateFieldKey({ adminUrl: inject("adminUrl"), currentKey: NEW, previousKey: OLD, onUnreadable: "skip" });
    expect(r.columns).toEqual(expect.arrayContaining(["hub.guardian_contacts.name_enc", "hub.guardian_contacts.email_enc", "hub.interviews.meeting_url_enc", "hub_auth.totp_factors.secret_enc", "hub.applicant_accommodations.detail_enc"]));
    expect(r.rotated).toBeGreaterThanOrEqual(2);
    const value = await guardianName();
    expect(decryptWithKey(NEW, value)).toBe("Pat Example");
    expect(decryptWithKey(OLD, value)).toBeNull();

    const again = await rotateFieldKey({ adminUrl: inject("adminUrl"), currentKey: NEW, previousKey: OLD, onUnreadable: "skip" });
    expect(again.rotated).toBe(0);
    expect(await guardianName()).toBe(value);
  });
});
