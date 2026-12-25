import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NoteSaver, SAVE_AFTER_MS, type SaveResult, type SaveState } from "@/lib/call/note-saver";

/** A saver whose saves finish only when the test says so. */
function setup(initial = "", beacon = true) {
  const saves: { text: string; finish: (r: SaveResult) => Promise<void> }[] = [];
  const sent: string[] = [];
  const states: SaveState[] = [];
  const saver = new NoteSaver(
    initial,
    (text) => new Promise((resolve) => saves.push({ text, finish: async (r) => { resolve(r); await vi.advanceTimersByTimeAsync(0); } })),
    (text) => (beacon ? (sent.push(text), true) : false),
    (s) => states.push(s),
  );
  return { saver, saves, sent, states };
}
const wait = () => vi.advanceTimersByTimeAsync(SAVE_AFTER_MS);

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("NoteSaver", () => {
  it("saves once, a moment after the last key", async () => {
    const { saver, saves, states } = setup();
    saver.type("a");
    await vi.advanceTimersByTimeAsync(SAVE_AFTER_MS - 1);
    saver.type("ab");
    await wait();
    expect(saves.map((s) => s.text)).toEqual(["ab"]);
    await saves[0]!.finish({ ok: true });
    expect(states.at(-1)).toBe("saved");
  });

  it("sends words typed just before leaving, once", async () => {
    const { saver, saves, sent } = setup("old");
    saver.type("old and new");
    saver.flush();
    saver.flush(); // closing a tab fires more than one event
    expect(sent).toEqual(["old and new"]);
    // If the page is still open after all, the usual save follows and says whether it worked.
    await wait();
    expect(saves.map((s) => s.text)).toEqual(["old and new"]);
  });

  it("sends nothing when everything is saved, or nothing was typed", async () => {
    const { saver, saves, sent } = setup("old");
    saver.flush();
    saver.type("new");
    await wait();
    await saves[0]!.finish({ ok: true });
    saver.flush();
    expect(sent).toEqual([]);
  });

  it("sends an emptied note too, so clearing it sticks", () => {
    const { saver, sent } = setup("old");
    saver.type("");
    saver.flush();
    expect(sent).toEqual([""]);
  });

  it("keeps a failed save for leaving, and says what went wrong", async () => {
    const { saver, saves, sent, states } = setup();
    saver.type("a");
    await wait();
    await saves[0]!.finish({ ok: false, error: "No." });
    expect(states.at(-1)).toEqual({ error: "No." });
    saver.flush();
    expect(sent).toEqual(["a"]);
  });

  it("never has two saves going at once; words typed meanwhile are saved next", async () => {
    const { saver, saves, states } = setup();
    saver.type("a");
    await wait();
    saver.type("ab");
    await wait();
    expect(saves.map((s) => s.text)).toEqual(["a"]);
    await saves[0]!.finish({ ok: true });
    expect(states.at(-1)).not.toBe("saved");
    await wait();
    expect(saves.map((s) => s.text)).toEqual(["a", "ab"]);
    await saves[1]!.finish({ ok: true });
    expect(states.at(-1)).toBe("saved");
  });

  it("falls back to a normal save when the browser won't take the beacon", () => {
    const { saver, saves } = setup("", false);
    saver.type("long note");
    saver.flush();
    expect(saves.map((s) => s.text)).toEqual(["long note"]);
  });
});
