// Leaders need an authenticator app unless the owner switched it off for the site (STAFF_TWO_STEP=off).
// Interviewers never need one. With it off, sign-in is still password + emailed code.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Viewer } from "../../src/lib/auth/viewer";

const saved = { ...process.env };
afterEach(() => {
  process.env = { ...saved };
});

async function load(setting?: "required" | "off") {
  vi.resetModules();
  if (setting) process.env.STAFF_TWO_STEP = setting;
  else delete process.env.STAFF_TWO_STEP;
  return import("../../src/lib/auth/viewer");
}

const viewer = (role: string, verified: boolean) =>
  ({
    userId: "u", email: "x@example.org", totpEnrolled: true, hasApplicantProfile: false,
    session: { id: "s", userId: "u", email: "x@example.org", persistent: false, mfaVerifiedAt: verified ? new Date() : null, stepUpAt: null },
    staff: { staffMemberId: "m", displayName: "X", confidentialityAcknowledged: true, roles: [{ role, departmentId: null }] },
  }) as unknown as Viewer;

describe("two-step sign-in for staff", () => {
  it("is required for leaders by default, and satisfied only once the session is verified", async () => {
    const { requiresMfa, twoStepSatisfied } = await load();
    for (const role of ["super_admin", "president", "coordinator", "department_lead"]) {
      expect(requiresMfa(viewer(role, false)), role).toBe(true);
      expect(twoStepSatisfied(viewer(role, false)), role).toBe(false);
      expect(twoStepSatisfied(viewer(role, true)), role).toBe(true);
    }
  });

  it("is never required for interviewers", async () => {
    const { requiresMfa, twoStepSatisfied } = await load("required");
    expect(requiresMfa(viewer("interviewer", false))).toBe(false);
    expect(twoStepSatisfied(viewer("interviewer", false))).toBe(true);
  });

  it("is not required for anyone when the site switches it off", async () => {
    const { requiresMfa, twoStepSatisfied } = await load("off");
    for (const role of ["super_admin", "president", "coordinator", "department_lead"]) {
      expect(requiresMfa(viewer(role, false)), role).toBe(false);
      expect(twoStepSatisfied(viewer(role, false)), role).toBe(true);
    }
  });
});
