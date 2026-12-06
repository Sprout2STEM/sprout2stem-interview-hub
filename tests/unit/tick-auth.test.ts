// The job runner endpoint runs only for a caller holding one of the scheduler secrets.
import { describe, expect, it } from "vitest";
import { tickAuthorized } from "../../src/lib/jobs/tick-auth";

const jobs = "jobs-secret-0123456789abcdef";
const cron = "cron-secret-abcdef0123456789";

describe("job runner authorization", () => {
  it("accepts either scheduler secret as a bearer token", () => {
    expect(tickAuthorized(`Bearer ${jobs}`, [jobs, cron])).toBe(true);
    expect(tickAuthorized(`Bearer ${cron}`, [jobs, cron])).toBe(true);
    expect(tickAuthorized(`Bearer ${cron}`, [undefined, cron])).toBe(true);
  });

  it("refuses missing, wrong or malformed credentials", () => {
    expect(tickAuthorized(null, [jobs, cron])).toBe(false);
    expect(tickAuthorized("", [jobs, cron])).toBe(false);
    expect(tickAuthorized(`Bearer ${jobs}x`, [jobs, cron])).toBe(false);
    expect(tickAuthorized(jobs, [jobs, cron])).toBe(false);
    expect(tickAuthorized(`Basic ${jobs}`, [jobs, cron])).toBe(false);
  });

  it("never matches a secret that isn't set or is too short", () => {
    expect(tickAuthorized("Bearer ", [undefined, undefined])).toBe(false);
    expect(tickAuthorized("Bearer undefined", [undefined, undefined])).toBe(false);
    expect(tickAuthorized("Bearer ", ["", ""])).toBe(false);
    expect(tickAuthorized("Bearer short", ["short", undefined])).toBe(false);
  });
});
