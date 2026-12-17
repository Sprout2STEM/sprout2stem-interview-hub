import { describe, expect, it } from "vitest";
import { handOrder, stage } from "@/lib/call/stage";
import { shortcutFor } from "@/lib/call/shortcuts";

const key = (k: string, mods: Partial<{ ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean }> = {}) =>
  ({ key: k, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods });

describe("what fills the stage", () => {
  const ids = ["self", "ann", "bo"];

  it("is the grid by default", () => {
    expect(stage({ ids, pinned: null, view: "grid", lastSpeaker: "ann", presenting: null })).toBeNull();
  });

  it("is the pinned person, the others in the strip", () => {
    expect(stage({ ids, pinned: "bo", view: "grid", lastSpeaker: "ann", presenting: null })).toEqual({ main: "bo", strip: ["self", "ann"] });
  });

  it("is whoever spoke last in speaker view, and someone else, never you, when nobody has", () => {
    expect(stage({ ids, pinned: null, view: "speaker", lastSpeaker: "bo", presenting: null })).toEqual({ main: "bo", strip: ["self", "ann"] });
    expect(stage({ ids, pinned: null, view: "speaker", lastSpeaker: "self", presenting: null })?.main).toBe("ann");
    expect(stage({ ids, pinned: null, view: "speaker", lastSpeaker: null, presenting: null })?.main).toBe("ann");
  });

  it("puts a shared screen on the stage, unless someone is pinned", () => {
    expect(stage({ ids, pinned: null, view: "grid", lastSpeaker: null, presenting: "bo" })?.main).toBe("bo");
    expect(stage({ ids, pinned: "ann", view: "grid", lastSpeaker: null, presenting: "bo" })?.main).toBe("ann");
  });

  it("ignores a pin on someone who has left, and has no stage when you're alone", () => {
    expect(stage({ ids, pinned: "gone", view: "grid", lastSpeaker: null, presenting: null })).toBeNull();
    expect(stage({ ids: ["self"], pinned: null, view: "speaker", lastSpeaker: null, presenting: null })).toBeNull();
  });
});

describe("raised hands", () => {
  it("come first, in the order they went up", () => {
    const people = [{ id: "a", hand: null }, { id: "b", hand: 300 }, { id: "c", hand: 100 }, { id: "d", hand: null }];
    expect(handOrder(people).map((p) => p.id)).toEqual(["c", "b", "a", "d"]);
  });
});

describe("keyboard shortcuts", () => {
  it("are Ctrl or ⌘ with D (microphone), E (camera), and Alt+H (hand)", () => {
    expect(shortcutFor(key("d", { ctrlKey: true }))).toBe("mic");
    expect(shortcutFor(key("D", { metaKey: true }))).toBe("mic");
    expect(shortcutFor(key("e", { ctrlKey: true }))).toBe("camera");
    expect(shortcutFor(key("h", { ctrlKey: true, altKey: true }))).toBe("hand");
    expect(shortcutFor(key("˙", { metaKey: true, altKey: true }))).toBeNull(); // a Mac's Alt+H letter, without the code: nothing
  });

  it("leave plain typing and other combinations alone", () => {
    expect(shortcutFor(key("d"))).toBeNull();
    expect(shortcutFor(key("h", { ctrlKey: true }))).toBeNull();
    expect(shortcutFor(key("d", { ctrlKey: true, shiftKey: true }))).toBeNull();
  });
});
