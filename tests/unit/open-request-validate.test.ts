import { describe, expect, it } from "vitest";
import type { OpenForm, Question } from "@/lib/open-requests/types";
import { rawFromFormData, validateOpenRequest, type RawOpenRequest } from "@/lib/open-requests/validate";

const q = (id: string, over: Partial<Question> = {}): Question => ({
  id, track_id: null, position: 1, kind: "short_text", label: `Question ${id}`, help_text: "", required: true, options: [], max_length: null, ...over,
});

const SHARED = q("00000000-0000-4000-8000-000000000001", { label: "Why Sprout2STEM?", kind: "long_text", max_length: 50 });
const CS_ONLY = q("00000000-0000-4000-8000-000000000002", { track_id: "track-cs", label: "Discord username" });
const CS_CHOICE = q("00000000-0000-4000-8000-000000000003", { track_id: "track-cs", label: "Library meetings?", kind: "single_choice", options: ["Yes", "Sometimes", "No"] });
const MATH_OPTIONAL = q("00000000-0000-4000-8000-000000000004", { track_id: "track-math", label: "Anything else?", required: false });

const FORM: OpenForm = {
  cycle: { id: "cycle", name: "Spring 2027 recruitment" },
  formVersionId: "form",
  noticeVersion: "2026-12-2",
  tracks: [
    { id: "track-cs", name: "Computer Science", description: "" },
    { id: "track-math", name: "Math", description: "" },
  ],
  shared: [SHARED],
  byTrack: { "track-cs": [CS_ONLY, CS_CHOICE], "track-math": [MATH_OPTIONAL] },
};

const valid = (over: Partial<RawOpenRequest> = {}): RawOpenRequest => ({
  age: "18_plus", firstName: "Robin", lastName: "Testperson", email: "Robin@Example.com", grade: "10", school: "",
  guardianEmail: "", track: "track-cs", times: "Weekday evenings", privacy: true,
  answers: { [SHARED.id]: "I like teaching.", [CS_ONLY.id]: "robin#1", [CS_CHOICE.id]: "Yes" },
  ...over,
});

describe("validateOpenRequest", () => {
  it("accepts a complete request and keeps each answer's label", () => {
    const r = validateOpenRequest(FORM, valid());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.email).toBe("robin@example.com");
    expect(r.value.school).toBeNull();
    expect(r.value.answerList).toEqual([
      { label: "Why Sprout2STEM?", answer: "I like teaching." },
      { label: "Discord username", answer: "robin#1" },
      { label: "Library meetings?", answer: "Yes" },
    ]);
  });

  it("flags a missing required shared question next to that question", () => {
    const r = validateOpenRequest(FORM, valid({ answers: { [CS_ONLY.id]: "robin#1", [CS_CHOICE.id]: "Yes" } }));
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error).toBe("Check the highlighted fields.");
    expect(r.fieldErrors[`q_${SHARED.id}`]).toBe("Answer this question.");
  });

  it("asks a department's questions only for that department", () => {
    const math = validateOpenRequest(FORM, valid({ track: "track-math", answers: { [SHARED.id]: "Yes please" } }));
    expect(math.ok).toBe(true);
    if (math.ok) expect(math.value.answers).toEqual({ [SHARED.id]: "Yes please" });
    const csMissing = validateOpenRequest(FORM, valid({ answers: { [SHARED.id]: "Yes please" } }));
    expect(csMissing.ok).toBe(false);
    if (!csMissing.ok) expect(Object.keys(csMissing.fieldErrors).sort()).toEqual([`q_${CS_ONLY.id}`, `q_${CS_CHOICE.id}`].sort());
  });

  it("refuses a choice that isn't one of the options", () => {
    const r = validateOpenRequest(FORM, valid({ answers: { ...valid().answers, [CS_CHOICE.id]: "Maybe" } }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.fieldErrors[`q_${CS_CHOICE.id}`]).toBe("Choose one of the options.");
  });

  it("refuses an answer over the question's length limit", () => {
    const r = validateOpenRequest(FORM, valid({ answers: { ...valid().answers, [SHARED.id]: "x".repeat(51) } }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.fieldErrors[`q_${SHARED.id}`]).toBe("Keep this under 50 characters.");
  });

  it("needs a parent or guardian email for 13 to 17", () => {
    const r = validateOpenRequest(FORM, valid({ age: "13_17", guardianEmail: "" }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.fieldErrors.guardian_email).toBe("Enter a parent or guardian's email address.");
    expect(validateOpenRequest(FORM, valid({ age: "13_17", guardianEmail: "parent@example.com" })).ok).toBe(true);
  });

  it("needs name, email, grade, department, times and the privacy tick box", () => {
    const r = validateOpenRequest(FORM, valid({ firstName: " ", email: "nope", grade: "", track: "", times: "", privacy: false, answers: {} }));
    expect(r.ok).toBe(false);
    // With no department chosen, the shared questions are still required.
    if (!r.ok) expect(Object.keys(r.fieldErrors).sort()).toEqual(["email", "first_name", "grade", "privacy", `q_${SHARED.id}`, "times", "track"].sort());
  });

  it("keeps one-line fields on one line (they go into the email's subject)", () => {
    const r = validateOpenRequest(FORM, valid({ firstName: "Robin\r\nBcc: someone@example.com", lastName: "Test\tperson", grade: "10\n", school: "South\nBrunswick" }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.firstName).toBe("Robin Bcc: someone@example.com");
    expect(r.value.lastName).toBe("Test person");
    expect(r.value.grade).toBe("10");
    expect(r.value.school).toBe("South Brunswick");
  });

  it("never accepts under 13", () => {
    expect(validateOpenRequest(FORM, valid({ age: "under_13" })).ok).toBe(false);
  });
});

describe("rawFromFormData", () => {
  it("reads the fields, one value per question and several for multiple choice", () => {
    const multi = q("00000000-0000-4000-8000-000000000005", { track_id: "track-cs", kind: "multi_choice", options: ["A", "B"] });
    const form: OpenForm = { ...FORM, byTrack: { ...FORM.byTrack, "track-cs": [CS_ONLY, multi] } };
    const fd = new FormData();
    for (const [k, v] of Object.entries({ age: "18_plus", first_name: "Robin", last_name: "T", email: "r@example.com", grade: "10", track: "track-cs", times: "Evenings", privacy: "on" })) fd.set(k, v);
    fd.set(`q_${SHARED.id}`, "Because");
    fd.set(`q_${CS_ONLY.id}`, "robin#1");
    fd.append(`q_${multi.id}`, "A");
    fd.append(`q_${multi.id}`, "B");
    fd.set(`q_${MATH_OPTIONAL.id}`, "ignored: other department");
    const raw = rawFromFormData(fd, form);
    expect(raw.privacy).toBe(true);
    expect(raw.answers).toEqual({ [SHARED.id]: "Because", [CS_ONLY.id]: "robin#1", [multi.id]: ["A", "B"] });
  });
});
