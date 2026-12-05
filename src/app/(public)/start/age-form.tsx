"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { FormError } from "@/components/ui";
import { chooseAgeGroup } from "./actions";

const OPTIONS = [
  { value: "under_13", label: "Under 13" },
  { value: "13_17", label: "13 to 17" },
  { value: "18_plus", label: "18 or older" },
];

export function AgeScreenForm() {
  const [state, action] = useActionState(chooseAgeGroup, { error: null as string | null });
  return (
    <form action={action} className="space-y-6">
      <fieldset>
        <legend className="font-semibold">How old are you?</legend>
        <div className="mt-3 space-y-2">
          {OPTIONS.map((o) => (
            <label key={o.value} className="flex cursor-pointer items-center gap-3 rounded-[var(--radius-control)] border border-line-strong bg-surface px-4 py-3 has-[:checked]:border-leaf has-[:checked]:bg-leaf-tint">
              <input type="radio" name="age_group" value={o.value} required className="size-5 accent-[var(--color-leaf)]" />
              <span>{o.label}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <FormError message={state.error} />
      <SubmitButton>Continue</SubmitButton>
    </form>
  );
}
