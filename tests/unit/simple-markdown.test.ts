import { describe, expect, it } from "vitest";
import { parseSimpleMarkdown } from "../../src/components/simple-markdown";

describe("privacy notice markdown", () => {
  it("keeps a heading separate from the list that follows it on the next line", () => {
    expect(parseSimpleMarkdown("## What we collect\n- Your name\n- Your email\n\nWe never sell it.")).toEqual([
      { kind: "h2", text: "What we collect" },
      { kind: "ul", items: ["Your name", "Your email"] },
      { kind: "p", text: "We never sell it." },
    ]);
  });

  it("joins wrapped paragraph lines and splits a paragraph from a following list", () => {
    expect(parseSimpleMarkdown("First line\nsecond line\n- item\n### Small heading")).toEqual([
      { kind: "p", text: "First line second line" },
      { kind: "ul", items: ["item"] },
      { kind: "h3", text: "Small heading" },
    ]);
  });
});
