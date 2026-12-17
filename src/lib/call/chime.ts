/** A soft two-note chime (made with Web Audio, no sound file): someone is waiting to be let in. */
export function playChime() {
  if (typeof AudioContext === "undefined") return;
  try {
    const ctx = new AudioContext();
    const now = ctx.currentTime;
    for (const [i, freq] of [659.25, 987.77].entries()) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0, now + i * 0.16);
      gain.gain.linearRampToValueAtTime(0.12, now + i * 0.16 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.16 + 0.9);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + i * 0.16);
      osc.stop(now + i * 0.16 + 1);
    }
    setTimeout(() => void ctx.close(), 1500);
  } catch {
    // No sound available: the card still shows.
  }
}
