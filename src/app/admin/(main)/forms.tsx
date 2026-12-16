"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import {
  adminCodeAction, adminSignInAction, changeAdminPasswordAction,
  type AdminCodeState, type ChangePasswordState, type SignInState,
} from "./actions";
import { CodeStep } from "@/components/code-step";
import { SubmitButton } from "@/components/submit-button";
import { Alert, Button, Checkbox, Field, Input } from "@/components/ui";
import { friendlyAction } from "@/lib/forms/friendly-action";

const noAutocorrect = { autoCapitalize: "none", autoCorrect: "off", spellCheck: false } as const;

const adminCode = friendlyAction(adminCodeAction);
const adminSignIn = friendlyAction(adminSignInAction);
const changeAdminPassword = friendlyAction(changeAdminPasswordAction);

/** First-time setup and "Forgot the password?": a code to the team Gmail, then the new password. */
export function AdminCodeFlow({ mode, email }: { mode: "setup" | "forgot"; email: string }) {
  const [state, action] = useActionState(adminCode, { step: "start", error: null } as AdminCodeState);
  const [show, setShow] = useState(false);
  const e = state.fieldErrors ?? {};

  if (state.step === "code") {
    return <CodeStep action={action} email={email} expiresAt={state.expiresAt} devCode={state.devCode} error={state.error} submitLabel="Continue" />;
  }
  if (state.step === "password") {
    const type = show ? "text" : "password";
    return (
      <form action={action} className="space-y-5" noValidate>
        <input type="hidden" name="intent" value="password" />
        <Alert tone="success">Code accepted. Choose the admin password.</Alert>
        <Field label="New password" htmlFor="password" hint="At least 8 characters. Everyone on the team will use this password." error={e.password}>
          <Input id="password" name="password" type={type} autoComplete="new-password" required autoFocus {...noAutocorrect}
            aria-invalid={!!e.password || undefined} />
        </Field>
        <Field label="Confirm new password" htmlFor="confirm" error={e.confirm}>
          <Input id="confirm" name="confirm" type={type} autoComplete="new-password" required {...noAutocorrect} aria-invalid={!!e.confirm || undefined} />
        </Field>
        <Checkbox label="Show passwords" checked={show} onChange={(ev) => setShow(ev.target.checked)} />
        <SubmitButton pendingLabel="Saving…">Save password</SubmitButton>
      </form>
    );
  }
  return (
    <form action={action} className="space-y-5">
      <input type="hidden" name="intent" value="send" />
      <input type="hidden" name="mode" value={mode} />
      <p className="text-ink-2">
        We&apos;ll email a code to <strong>{email}</strong>. Only someone who can open that inbox can {mode === "setup" ? "set" : "reset"} the password.
      </p>
      {state.error && <Alert tone="danger">{state.error}</Alert>}
      <SubmitButton pendingLabel="Sending…">{mode === "setup" ? "Email me a setup code" : "Email me a code"}</SubmitButton>
    </form>
  );
}

export function AdminSignInForm() {
  const [state, action] = useActionState(adminSignIn, { error: null } as SignInState);
  const [show, setShow] = useState(false);
  return (
    <form action={action} className="space-y-5" noValidate>
      {state.error && <Alert tone="danger">{state.error}</Alert>}
      <Field label="Password" htmlFor="password">
        <Input id="password" name="password" type={show ? "text" : "password"} autoComplete="current-password" required autoFocus {...noAutocorrect}
          aria-invalid={!!state.error || undefined} />
      </Field>
      <Checkbox label="Show password" checked={show} onChange={(ev) => setShow(ev.target.checked)} />
      <div className="flex flex-wrap items-center gap-4">
        <SubmitButton pendingLabel="Checking…">Sign in</SubmitButton>
        <Link href="/admin/forgot" transitionTypes={["nav-forward"]} className="text-sm">Forgot the password?</Link>
      </div>
    </form>
  );
}

export function ChangePasswordForm() {
  const [state, action] = useActionState(changeAdminPassword, { error: null } as ChangePasswordState);
  const [show, setShow] = useState(false);
  const e = state.fieldErrors ?? {};
  const type = show ? "text" : "password";
  return (
    <form action={action} className="space-y-5" noValidate>
      {state.done && <Alert tone="success">Password changed. Other browsers have been signed out.</Alert>}
      {state.error && <Alert tone="danger">{state.error}</Alert>}
      <Field label="Current password" htmlFor="current" error={e.current}>
        <Input id="current" name="current" type={type} autoComplete="current-password" required {...noAutocorrect} aria-invalid={!!e.current || undefined} />
      </Field>
      <Field label="New password" htmlFor="password" hint="At least 8 characters." error={e.password}>
        <Input id="password" name="password" type={type} autoComplete="new-password" required {...noAutocorrect} aria-invalid={!!e.password || undefined} />
      </Field>
      <Field label="Confirm new password" htmlFor="confirm" error={e.confirm}>
        <Input id="confirm" name="confirm" type={type} autoComplete="new-password" required {...noAutocorrect} aria-invalid={!!e.confirm || undefined} />
      </Field>
      <Checkbox label="Show passwords" checked={show} onChange={(ev) => setShow(ev.target.checked)} />
      <SubmitButton pendingLabel="Saving…">Change password</SubmitButton>
    </form>
  );
}

/** Two clicks to delete, so a request isn't lost by one slip. */
export function DeleteRequestButton({ id, action }: { id: string; action: (fd: FormData) => Promise<void> }) {
  const [confirming, setConfirming] = useState(false);
  if (!confirming) {
    return <Button type="button" variant="danger" onClick={() => setConfirming(true)}>Delete request</Button>;
  }
  return (
    <form action={action} className="flex flex-wrap items-center gap-3"
      onSubmit={(e) => {
        // The request tips over, spins a little and falls away (#34; globals.css .fall-away), then it's deleted.
        const form = e.currentTarget;
        const card = form.closest("[data-request]");
        if (form.dataset.fell || !card || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
        e.preventDefault();
        card.classList.add("fall-away");
        window.setTimeout(() => {
          form.dataset.fell = "true";
          form.requestSubmit();
        }, 700);
      }}>
      <input type="hidden" name="id" value={id} />
      <span className="font-semibold">Delete this request for good?</span>
      <SubmitButton variant="danger" pendingLabel="Deleting…">Yes, delete it</SubmitButton>
      <Button type="button" variant="secondary" onClick={() => setConfirming(false)}>Keep it</Button>
    </form>
  );
}
