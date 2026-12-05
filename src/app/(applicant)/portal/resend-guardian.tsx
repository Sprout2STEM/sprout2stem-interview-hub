"use client";

import { useActionState } from "react";
import { resendGuardianAction, type ActionState } from "./actions";

export function ResendGuardianButton() {
  const [state, action, pending] = useActionState<ActionState>(async () => resendGuardianAction(), { error: null });
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <button className="font-semibold text-sky underline underline-offset-2" disabled={pending}>
        {pending ? "Sending…" : "Send the email again"}
      </button>
      {state.ok && <span role="status" className="text-sm text-leaf-dark">{state.ok}</span>}
      {state.error && <span role="alert" className="text-sm text-danger">{state.error}</span>}
    </form>
  );
}
