"use client";

import { useActionState, useState } from "react";
import { generateCodeAction, type GenerateState } from "./actions";
import { SubmitButton } from "@/components/submit-button";
import { Alert, Button, Checkbox, Field, FormError, Input, Select } from "@/components/ui";

export function GenerateCodeForm({ departments }: { departments: { trackId: string; name: string }[] }) {
  const [state, action, pending] = useActionState<GenerateState, FormData>(generateCodeAction, { error: null });
  const [hidden, setHidden] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  async function copy(what: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
    } catch {
      setCopied(null);
    }
  }

  if (state.code && hidden !== state.code) {
    const message = [
      `Hi${state.label ? ` ${state.label}` : ""}! Here's your Sprout2STEM application for ${state.department}.`,
      "",
      `1. Go to ${state.link}`,
      `2. Enter this application password: ${state.code}`,
      "",
      `It works for one person${state.expires ? ` until ${state.expires}` : ""}. Your answers save as you go, so you can finish later.`,
    ].join("\n");
    return (
      <div className="space-y-4">
        <Alert tone="success" title={`Application password for ${state.department}${state.label ? ` (${state.label})` : ""}`}>
          Copy it now: for safety it&apos;s only shown once. If it gets lost, turn it off below and make a new one.
        </Alert>
        <div className="rounded-[var(--radius-panel)] border border-line bg-surface p-4">
          <p className="text-sm text-ink-3">Application password</p>
          <p className="mt-1 font-mono text-2xl font-bold tracking-wider" data-testid="new-code">{state.code}</p>
          <p className="mt-3 text-sm text-ink-3">Link</p>
          <p className="mt-1 break-all">{state.link}</p>
          {state.expires && <p className="mt-3 text-sm text-ink-3">Works until {state.expires}</p>}
        </div>
        <div>
          <p className="mb-1.5 font-semibold">Message to send them</p>
          <pre className="whitespace-pre-wrap rounded-[var(--radius-control)] bg-sunken p-3 font-sans text-ink-2">{message}</pre>
        </div>
        <div className="flex flex-wrap gap-3" aria-live="polite">
          <Button type="button" onClick={() => copy("message", message)}>{copied === "message" ? "Message copied" : "Copy message"}</Button>
          <Button type="button" variant="secondary" onClick={() => copy("code", state.code!)}>{copied === "code" ? "Password copied" : "Copy password only"}</Button>
          <Button type="button" variant="quiet" onClick={() => { setHidden(state.code!); setCopied(null); }}>Make another</Button>
        </div>
      </div>
    );
  }

  return (
    <form action={action} className="space-y-4">
      <Field label="Department" htmlFor="track_id">
        <Select id="track_id" name="track_id" required defaultValue="">
          <option value="" disabled>Choose a department</option>
          {departments.map((d) => <option key={d.trackId} value={d.trackId}>{d.name}</option>)}
        </Select>
      </Field>
      <Field label="Who is it for?" htmlFor="label" optional hint="Only you and the team see this, to keep track of who got which password.">
        <Input id="label" name="label" maxLength={120} placeholder="Applicant's name" />
      </Field>
      <Field label="Works for" htmlFor="expires_days">
        <Select id="expires_days" name="expires_days" defaultValue="14">
          <option value="7">7 days</option>
          <option value="14">14 days</option>
          <option value="30">30 days</option>
          <option value="never">Until applications close</option>
        </Select>
      </Field>
      <Checkbox name="lock" defaultChecked label="Stops working once the application is submitted" hint="Recommended. If unticked, it stays valid until it expires (still for this one person only)." />
      <FormError message={state.error} />
      <SubmitButton pending={pending} pendingLabel="Generating…">Generate application password</SubmitButton>
    </form>
  );
}
