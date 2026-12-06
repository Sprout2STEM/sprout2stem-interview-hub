/**
 * How the interview panel is described to applicants, from the round's panel size ("Interviewers per
 * panel"). Pages must never promise two interviewers when the round runs with one.
 */
const WORDS = ["none", "one", "two", "three", "four"];
const size = (n: number | null | undefined) => (n && n > 0 ? n : 2);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "a student interviewer" or "two student interviewers". */
export function panelWords(n: number | null | undefined): string {
  const k = size(n);
  return k === 1 ? "a student interviewer" : `${WORDS[k] ?? k} student interviewers`;
}

/** Who asks the questions: "Your interviewer" or "Two interviewers". */
export function panelWho(n: number | null | undefined): string {
  const k = size(n);
  return k === 1 ? "Your interviewer" : `${cap(WORDS[k] ?? String(k))} interviewers`;
}

/** The promise on the home page about who is in the room. */
export function panelPromise(n: number | null | undefined): string {
  const k = size(n);
  return k === 1
    ? "A student interviewer from our recruitment team runs each interview."
    : `${cap(WORDS[k] ?? String(k))} interviewers are always present. You'll never interview one-on-one.`;
}
