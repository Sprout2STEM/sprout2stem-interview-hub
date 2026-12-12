"use client";

// Inside the admin layout, so the team keeps the header and its links.
import { ErrorScreen } from "@/components/error-screen";

export default function Error({ error, retry }: { error: unknown; retry: () => void }) {
  return <ErrorScreen error={error} retry={retry} />;
}
