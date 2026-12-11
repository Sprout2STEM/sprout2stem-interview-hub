/** How a request's number is shown: S2S-0042 (the same style as Applicant IDs). */
export function formatReference(n: string | number | bigint): string {
  return `S2S-${String(n).padStart(4, "0")}`;
}
