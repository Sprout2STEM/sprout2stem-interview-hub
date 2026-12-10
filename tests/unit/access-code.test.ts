import { describe, expect, it } from "vitest";
import { accessCodeHash, CODE_ALPHABET, generateAccessCode, normalizeAccessCode } from "@/lib/access-code";
import { applicantId, interviewStatus } from "@/lib/applicant-id";

describe("application passwords", () => {
  it("are 12 unambiguous characters in three groups, and differ every time", () => {
    const codes = new Set(Array.from({ length: 200 }, () => generateAccessCode()));
    expect(codes.size).toBe(200);
    for (const c of codes) {
      expect(c).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
      expect([...c.replace(/-/g, "")].every((ch) => CODE_ALPHABET.includes(ch))).toBe(true);
      expect(c).not.toMatch(/[ILO01]/);
    }
  });

  it("are accepted however they're typed", () => {
    expect(normalizeAccessCode("k7qf 2mxp 9dtr")).toBe("K7QF-2MXP-9DTR");
    expect(normalizeAccessCode(" K7QF-2MXP-9DTR ")).toBe("K7QF-2MXP-9DTR");
    expect(normalizeAccessCode("K7QF2MXP9DTR")).toBe("K7QF-2MXP-9DTR");
    expect(accessCodeHash(normalizeAccessCode("k7qf2mxp9dtr")!)).toBe(accessCodeHash("K7QF-2MXP-9DTR"));
  });

  it("refuse anything that can't be a code", () => {
    expect(normalizeAccessCode("")).toBeNull();
    expect(normalizeAccessCode("K7QF-2MXP-9DT")).toBeNull();
    expect(normalizeAccessCode("K7QF-2MXP-9DTRX")).toBeNull();
    expect(normalizeAccessCode("O0IL-2MXP-9DTR")).toBeNull();
    expect(normalizeAccessCode("'; drop table--")).toBeNull();
  });

  it("are stored only as a hash", () => {
    const h = accessCodeHash("K7QF-2MXP-9DTR");
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(h).not.toContain("K7QF");
  });
});

describe("Applicant IDs and interview status", () => {
  it("show the application number as S2S-0001", () => {
    expect(applicantId("1")).toBe("S2S-0001");
    expect(applicantId(42)).toBe("S2S-0042");
    expect(applicantId("12345")).toBe("S2S-12345");
    expect(applicantId(null)).toBe("—");
  });

  it("put the decision first, then the latest interview", () => {
    expect(interviewStatus(null, null)).toBe("Not scheduled");
    expect(interviewStatus("scheduled", null)).toBe("Scheduled");
    expect(interviewStatus("in_progress", null)).toBe("Scheduled");
    expect(interviewStatus("completed", null)).toBe("Interviewed");
    expect(interviewStatus("no_show", null)).toBe("Missed interview");
    expect(interviewStatus("completed", "accept")).toBe("Accepted");
    expect(interviewStatus("completed", "decline")).toBe("Rejected");
    expect(interviewStatus(null, "waitlist")).toBe("Waitlisted");
  });
});
