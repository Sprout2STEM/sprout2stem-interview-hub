"use client";

import type { ComponentProps } from "react";
import { useFormStatus } from "react-dom";
import { buttonClass } from "./ui";

/**
 * Submit button that shows a pending label. Pass `pending` when the form submits through a transition.
 * It squashes when pressed and stretches back on a spring (.squash, globals.css).
 */
export function SubmitButton({
  children, pendingLabel, variant = "primary", className, pending: pendingProp, disabled, ...rest
}: ComponentProps<"button"> & { pendingLabel?: string; variant?: "primary" | "secondary" | "quiet" | "danger"; pending?: boolean }) {
  const status = useFormStatus();
  const pending = pendingProp ?? status.pending;
  return (
    <button type="submit" {...rest} aria-disabled={pending || disabled || undefined} disabled={pending || disabled} className={buttonClass(variant, `squash ${className ?? ""}`)}>
      {pending ? (pendingLabel ?? "Working…") : children}
    </button>
  );
}
