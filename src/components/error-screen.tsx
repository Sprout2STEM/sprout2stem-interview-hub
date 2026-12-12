"use client";

// What shows in place of a page when something on it fails. A page loaded before the Hub was updated
// (a button whose server code has since changed) gets its own plain explanation and a reload.
import { unstable_isUnrecognizedActionError } from "next/navigation";
import { useEffect } from "react";
import { Button } from "./ui";

export function ErrorScreen({ error, retry }: { error: unknown; retry: () => void }) {
  const outOfDate = unstable_isUnrecognizedActionError(error);
  useEffect(() => {
    if (!outOfDate) console.error(error);
  }, [error, outOfDate]);
  return (
    <section aria-labelledby="error-title" className="glass rise mx-auto mt-6 max-w-xl rounded-[var(--radius-panel)] px-6 py-12 text-center">
      <h1 id="error-title" className="display-title text-[2rem] leading-tight">
        {outOfDate ? "This page is out of date" : "Something went wrong"}
      </h1>
      <p className="mt-3 text-ink-2">
        {outOfDate
          ? "The Hub was updated after you opened this page, so that last click didn't go through. Reload the page to pick up where you left off."
          : "That didn't go through. Try again, and if it keeps happening, reload the page."}
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <Button onClick={() => window.location.reload()}>Reload page</Button>
        {!outOfDate && <Button variant="secondary" onClick={() => retry()}>Try again</Button>}
      </div>
    </section>
  );
}
