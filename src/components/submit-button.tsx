"use client";

import type { ComponentProps } from "react";
import { useFormStatus } from "react-dom";
import { buttonClass } from "./ui";

export function SubmitButton({
  children, pendingLabel, variant = "primary", className, ...rest
}: ComponentProps<"button"> & { pendingLabel?: string; variant?: "primary" | "secondary" | "quiet" | "danger" }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" aria-disabled={pending} disabled={pending || rest.disabled} className={buttonClass(variant, className)} {...rest}>
      {pending ? (pendingLabel ?? "Working…") : children}
    </button>
  );
}
