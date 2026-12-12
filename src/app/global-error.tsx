"use client";

// Only when the root layout itself fails: it brings its own page and styles.
import "./globals.css";
import { ErrorScreen } from "@/components/error-screen";

export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en">
      <body>
        <title>Something went wrong · Sprout2STEM Interview Hub</title>
        <main id="main" tabIndex={-1}>
          <ErrorScreen error={error} retry={retry} />
        </main>
      </body>
    </html>
  );
}
