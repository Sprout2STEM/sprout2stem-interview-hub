"use client";

// Inside the public layout, so applicants keep the header and footer.
import { ErrorScreen } from "@/components/error-screen";

export default function Error({ error, retry }: { error: unknown; retry: () => void }) {
  return <ErrorScreen error={error} retry={retry} />;
}
