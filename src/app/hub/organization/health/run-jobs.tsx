"use client";

import { useActionState } from "react";
import { runJobsNowAction } from "../actions";
import { Alert, Button } from "@/components/ui";

export function RunJobsButton() {
  const [state, action, pending] = useActionState(async () => runJobsNowAction(), { error: null as string | null, ok: null as string | null | undefined });
  return (
    <form action={action} className="space-y-2">
      <Button variant="secondary" disabled={pending}>{pending ? "Running…" : "Run scheduled jobs now"}</Button>
      {state.ok && <Alert tone="success">{state.ok}</Alert>}
    </form>
  );
}
