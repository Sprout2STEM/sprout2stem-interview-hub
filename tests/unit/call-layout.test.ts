import { describe, expect, it } from "vitest";
import { gridColumns, initials } from "@/lib/call/layout";

describe("call grid", () => {
  it("fits 1 to 4 people like Google Meet", () => {
    expect(gridColumns(1, true)).toBe(1);
    expect(gridColumns(2, true)).toBe(2);
    expect(gridColumns(2, false)).toBe(1);
    expect(gridColumns(3, true)).toBe(2);
    expect(gridColumns(4, true)).toBe(2);
    expect(gridColumns(4, false)).toBe(2);
    expect(gridColumns(0, true)).toBe(1);
  });

  it("shows a person's initial when their camera is off", () => {
    expect(initials("Robin T.")).toBe("R");
    expect(initials("  priya ")).toBe("P");
    expect(initials("")).toBe("?");
  });
});
