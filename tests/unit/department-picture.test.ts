import { describe, expect, it } from "vitest";
import { departmentPicture } from "@/components/sea/pixel-icon";

describe("the picture beside each department", () => {
  it("follows the department's name", () => {
    expect(departmentPicture("Robotics")).toBe("robot");
    expect(departmentPicture("Coding")).toBe("code");
    expect(departmentPicture("Math Circle")).toBe("maths");
    expect(departmentPicture("Outreach & Events")).toBe("megaphone");
    expect(departmentPicture("Science Labs")).toBe("flask");
    expect(departmentPicture("Tutoring & Mentoring")).toBe("book");
  });

  it("falls back to the clover for a name it doesn't know", () => {
    expect(departmentPicture("Treasury")).toBe("clover");
    expect(departmentPicture("")).toBe("clover");
  });
});
