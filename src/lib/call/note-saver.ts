/**
 * Saves a note a moment after you stop typing, and at once when the page is closing. Kept apart from
 * the panel (components/call/interview-panel.tsx) so its rules can be tested without a browser:
 *
 * • one save at a time, so an older version can't land after a newer one;
 * • words typed during a save, or whose save failed, still count as unsaved;
 * • flush() hands anything unsaved to `sendNow`, which outlives the page (a beacon) but can't say
 *   whether it arrived; so if the page does stay open, the usual save still follows.
 */
export type SaveResult = { ok: boolean; error?: string };
export type SaveState = "typing" | "saving" | "saved" | { error: string };

export const SAVE_AFTER_MS = 800;

export class NoteSaver {
  private text: string;
  private kept: string;
  private sent: string | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private saving = false;

  constructor(
    initial: string,
    private readonly save: (text: string) => Promise<SaveResult>,
    /** Sends the text without waiting for an answer; false if the browser wouldn't take it. */
    private readonly sendNow: (text: string) => boolean,
    private readonly onState: (state: SaveState) => void,
  ) {
    this.text = this.kept = initial;
  }

  type(text: string) {
    this.text = text;
    this.onState("typing");
    this.wait();
  }

  /** The panel or the page is going away: send whatever isn't saved yet. */
  flush() {
    if (this.text === this.kept || this.text === this.sent) return;
    if (this.sendNow(this.text)) this.sent = this.text;
    else {
      this.stopWaiting();
      void this.run();
    }
  }

  private wait() {
    this.stopWaiting();
    this.timer = setTimeout(() => void this.run(), SAVE_AFTER_MS);
  }

  private stopWaiting() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private async run() {
    this.timer = null;
    if (this.saving) return; // the save under way looks again when it's done
    this.saving = true;
    const text = this.text;
    this.onState("saving");
    const result = await this.save(text).catch((): SaveResult => ({ ok: false, error: "Couldn't reach the Hub. Your note is still here; it will save when you type again." }));
    this.saving = false;
    if (result.ok) this.kept = text;
    if (this.timer) return; // typed again since; that save is on its way
    if (this.text !== text) return this.wait();
    this.onState(result.ok ? "saved" : { error: result.error ?? "Couldn't save. Try again." });
  }
}
