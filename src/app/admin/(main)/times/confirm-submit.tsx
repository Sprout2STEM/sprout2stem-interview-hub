"use client";

import { useState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { Button } from "@/components/ui";

/** A button that asks once more before doing something that affects an applicant. */
export function ConfirmSubmit({ action, fields, label, confirm }: {
  action: (fd: FormData) => Promise<void>; fields: Record<string, string>; label: string; confirm: string;
}) {
  const [asking, setAsking] = useState(false);
  if (!asking) return <Button type="button" variant="secondary" onClick={() => setAsking(true)}>{label}</Button>;
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      {Object.entries(fields).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <SubmitButton variant="danger" pendingLabel="Working…">{confirm}</SubmitButton>
      <Button type="button" variant="quiet" onClick={() => setAsking(false)}>Keep it</Button>
    </form>
  );
}
