// Forms call the server through Next.js. Two failures aren't the form's fault and shouldn't replace
// the page: the page was loaded before the Hub was updated (its form no longer matches the server),
// or the connection dropped. Both become a message in the form, with everything typed kept.
import { unstable_isUnrecognizedActionError } from "next/navigation";

export const OUT_OF_DATE = "This page is out of date because the Hub was updated after you opened it. Reload the page, then try again.";
export const NO_CONNECTION = "We couldn't reach the Hub. Check your internet connection, then try again.";

const isNetworkFailure = (e: unknown) =>
  e instanceof TypeError && /fetch|network|load failed/i.test(e.message);

/** Wraps a form's server action. Anything else, redirects included, passes through untouched. */
export function friendlyAction<S extends { error: string | null }>(action: (prev: S, fd: FormData) => Promise<S>) {
  return async (prev: S, fd: FormData): Promise<S> => {
    try {
      return await action(prev, fd);
    } catch (e) {
      if (unstable_isUnrecognizedActionError(e)) return { ...prev, error: OUT_OF_DATE };
      if (isNetworkFailure(e)) return { ...prev, error: NO_CONNECTION };
      throw e;
    }
  };
}
