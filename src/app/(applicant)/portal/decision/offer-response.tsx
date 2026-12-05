"use client";

import { useActionState } from "react";
import { respondOfferAction } from "./actions";
import { Alert, Button } from "@/components/ui";

export function OfferResponse({ offerId }: { offerId: string }) {
  const [state, action, pending] = useActionState(respondOfferAction, { error: null as string | null, ok: null as string | null });
  if (state.ok) return <Alert tone="success">{state.ok}</Alert>;
  return (
    <form action={action} className="flex flex-wrap gap-3">
      <input type="hidden" name="offer_id" value={offerId} />
      <Button name="response" value="accepted" disabled={pending}>Accept my place</Button>
      <Button name="response" value="declined" variant="secondary" disabled={pending}>Decline</Button>
      {state.error && <div className="w-full"><Alert tone="danger">{state.error}</Alert></div>}
    </form>
  );
}
