import { describe, expect, it } from "vitest";
import { splitLinks } from "@/lib/call/chat";

describe("links in chat messages", () => {
  it("makes web links clickable and leaves the rest as text", () => {
    expect(splitLinks("See https://example.org/kit?id=3 for the kit")).toEqual([
      { text: "See " },
      { text: "https://example.org/kit?id=3", href: "https://example.org/kit?id=3" },
      { text: " for the kit" },
    ]);
  });

  it("leaves a full stop or bracket after a link out of it", () => {
    expect(splitLinks("(http://a.test/x).")).toEqual([{ text: "(" }, { text: "http://a.test/x", href: "http://a.test/x" }, { text: ")." }]);
  });

  it("never links anything but http and https", () => {
    expect(splitLinks("javascript:alert(1) and data:text/html,hi")).toEqual([{ text: "javascript:alert(1) and data:text/html,hi" }]);
  });

  it("handles plain text and empty text", () => {
    expect(splitLinks("Thanks!")).toEqual([{ text: "Thanks!" }]);
    expect(splitLinks("")).toEqual([]);
  });
});
