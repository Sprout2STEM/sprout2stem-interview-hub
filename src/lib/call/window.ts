/**
 * When joining a call closes: 10 minutes after its booked end (the database enforces the same in
 * migration 0022). A call with no booked time never closes this way. People already in can finish.
 */
export const JOIN_CLOSES_AFTER_MS = 10 * 60 * 1000;

export function joinIsOver(endsAt: Date | null | undefined, now: number): boolean {
  return !!endsAt && now > endsAt.getTime() + JOIN_CLOSES_AFTER_MS;
}
