"use client";

import { ErrorScreen } from "@/components/error-screen";

export default function Error({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <main id="main" tabIndex={-1} className="min-h-[60vh]">
      <ErrorScreen error={error} retry={retry} />
    </main>
  );
}
