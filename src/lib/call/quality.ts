/**
 * How good a call connection is, from the browser's own measurements (RTCPeerConnection.getStats):
 * the round trip time and the share of packets lost. Shown as signal bars on each person's tile.
 */
export interface LinkStats {
  /** Round trip in milliseconds, or null if not measured yet. */
  rttMs: number | null;
  /** Packets lost, as a percentage of those expected, or null if not measured yet. */
  lossPct: number | null;
}

/** 3 bars: quick and clean; 2: a little slow or lossy; 1: struggling; 0: nothing measured yet. */
export function bars({ rttMs, lossPct }: LinkStats): 0 | 1 | 2 | 3 {
  if (rttMs === null && lossPct === null) return 0;
  const rtt = rttMs ?? 0;
  const loss = lossPct ?? 0;
  if (rtt < 150 && loss < 2) return 3;
  if (rtt < 300 && loss < 5) return 2;
  return 1;
}

/**
 * The most video each person sends to each other person, in bits a second. Everyone sends to everyone
 * (no server in between), so with three or four people each copy gets less.
 */
export function sendBitrate(people: number): number {
  return people <= 2 ? 2_500_000 : 900_000;
}
