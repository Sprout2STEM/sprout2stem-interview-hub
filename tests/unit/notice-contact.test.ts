// Privacy notices show the organization's real contact address instead of the drafts' placeholder.
import { describe, expect, it } from "vitest";
import { withContact } from "../../src/lib/applicant/privacy";

describe("contact address in privacy notices", () => {
  it("replaces the placeholder and the {{contact}} token with the organization's address", () => {
    expect(withContact("Questions? Email recruitment@example.invalid.", "team@sprout-club.org")).toBe("Questions? Email team@sprout-club.org.");
    expect(withContact("Write to {{contact}} or {{contact}}.", "team@sprout-club.org")).toBe("Write to team@sprout-club.org or team@sprout-club.org.");
  });

  it("leaves the text alone when no real contact is set", () => {
    const text = "Questions? Email recruitment@example.invalid.";
    expect(withContact(text, null)).toBe(text);
    expect(withContact(text, "")).toBe(text);
    expect(withContact(text, "recruitment@example.invalid")).toBe(text);
    expect(withContact(text, "not an email")).toBe(text);
  });

  it("doesn't touch other addresses in the notice", () => {
    expect(withContact("Contact privacy@school.edu.", "team@sprout-club.org")).toBe("Contact privacy@school.edu.");
  });
});
