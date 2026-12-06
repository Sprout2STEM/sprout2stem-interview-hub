"use client";

import { useActionState, useState } from "react";
import { SimpleMarkdownClient } from "@/components/simple-markdown-client";
import { SubmitButton } from "@/components/submit-button";
import { Alert, Checkbox, Field, FormError, Input, Select, Textarea } from "@/components/ui";
import { createProfile, type ProfileFormState } from "./actions";

const ACCOMMODATIONS = ["Extra time", "Captions or written questions", "Quiet room (in person)", "Flexible scheduling", "Something else"];
const GRADES = ["8th grade", "9th grade", "10th grade", "11th grade", "12th grade", "College or university", "Not in school", "Other"];

export function ProfileForm({ email, ageGroup, notice }: {
  email: string;
  ageGroup: "13_17" | "18_plus";
  notice: { version: string; title: string; body_md: string; status: string };
}) {
  const [state, action] = useActionState(createProfile, { errors: {}, formError: null } as ProfileFormState);
  const [age, setAge] = useState(ageGroup);
  const [needs, setNeeds] = useState(false);
  const e = state.errors;
  const v = state.values ?? {};
  const val = (k: string) => (typeof v[k] === "string" ? (v[k] as string) : undefined);
  const chosen = Array.isArray(v.accommodations) ? v.accommodations : [];
  const err = (k: string) => ({ "aria-invalid": !!e[k] || undefined, "aria-describedby": e[k] ? `${k}-error` : undefined });

  return (
    <form key={state.attempt ?? 0} action={action} className="space-y-10" noValidate>
      <fieldset className="space-y-5">
        <legend className="text-lg font-bold">About you</legend>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="First name" htmlFor="first_name" error={e.first_name}>
            <Input id="first_name" name="first_name" autoComplete="given-name" defaultValue={val("first_name")} required {...err("first_name")} />
          </Field>
          <Field label="Last name" htmlFor="last_name" error={e.last_name}>
            <Input id="last_name" name="last_name" autoComplete="family-name" defaultValue={val("last_name")} required {...err("last_name")} />
          </Field>
          <Field label="Name you'd like us to use" htmlFor="preferred_name" optional>
            <Input id="preferred_name" name="preferred_name" autoComplete="nickname" defaultValue={val("preferred_name")} />
          </Field>
          <Field label="Pronouns" htmlFor="pronouns" optional>
            <Input id="pronouns" name="pronouns" placeholder="she/her, he/him, they/them" defaultValue={val("pronouns")} />
          </Field>
          <Field label="School" htmlFor="school" optional>
            <Input id="school" name="school" autoComplete="organization" defaultValue={val("school")} />
          </Field>
          <Field label="Grade" htmlFor="grade_level" optional>
            <Select id="grade_level" name="grade_level" defaultValue={val("grade_level") ?? ""}>
              <option value="">Choose…</option>
              {GRADES.map((g) => <option key={g}>{g}</option>)}
            </Select>
          </Field>
        </div>
        <Field label="Email" htmlFor="email" hint="We'll use this for sign-in codes and updates about your application.">
          <Input id="email" value={email} readOnly disabled />
        </Field>
        <fieldset>
          <legend className="font-semibold">Age group</legend>
          <div className="mt-2 flex flex-wrap gap-4">
            {([["13_17", "13 to 17"], ["18_plus", "18 or older"]] as const).map(([v, l]) => (
              <label key={v} className="flex items-center gap-2">
                <input type="radio" name="age_group" value={v} checked={age === v} onChange={() => setAge(v)} className="size-5 accent-[var(--color-leaf)]" />
                {l}
              </label>
            ))}
          </div>
        </fieldset>
      </fieldset>

      {age === "13_17" && (
        <fieldset className="space-y-5">
          <legend className="text-lg font-bold">Parent or guardian</legend>
          <p className="text-ink-2">
            Because you&apos;re under 18, we&apos;ll email a parent or guardian to explain how interviews work. They&apos;ll need to
            acknowledge it before your interview. Only the recruitment coordinator and President can see these details.
          </p>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Their name" htmlFor="guardian_name" error={e.guardian_name}>
              <Input id="guardian_name" name="guardian_name" defaultValue={val("guardian_name")} required {...err("guardian_name")} />
            </Field>
            <Field label="Their email" htmlFor="guardian_email" error={e.guardian_email}>
              <Input id="guardian_email" name="guardian_email" type="email" defaultValue={val("guardian_email")} required {...err("guardian_email")} />
            </Field>
          </div>
        </fieldset>
      )}

      <fieldset className="space-y-4">
        <legend className="text-lg font-bold">Accommodations</legend>
        <Checkbox checked={needs} onChange={(ev) => setNeeds(ev.target.checked)} label="I'd like an accommodation for my interview" />
        {needs && (
          <div className="space-y-3 border-l-[3px] border-leaf-tint pl-4">
            {ACCOMMODATIONS.map((a) => <Checkbox key={a} name="accommodations" value={a} label={a} defaultChecked={chosen.includes(a)} />)}
            <Field label="Anything else that would help?" htmlFor="accommodation_detail" optional hint="Only the recruitment coordinator and President can read this.">
              <Textarea id="accommodation_detail" name="accommodation_detail" maxLength={1000} className="min-h-24" defaultValue={val("accommodation_detail")} />
            </Field>
          </div>
        )}
      </fieldset>

      <fieldset className="space-y-4">
        <legend className="text-lg font-bold">Privacy notice</legend>
        {notice.status !== "approved" && (
          <Alert tone="warning" title="Draft notice">This notice is a draft waiting for review by an adult adviser.</Alert>
        )}
        <div className="max-h-72 overflow-y-auto rounded-[var(--radius-panel)] border border-line bg-surface p-4 text-[0.95rem] text-ink-2" tabIndex={0} aria-label={notice.title}>
          <SimpleMarkdownClient source={notice.body_md} />
        </div>
        <div className="space-y-1.5">
          <Checkbox id="privacy" name="privacy" required defaultChecked={val("privacy") === "on"} label={`I've read the privacy notice (version ${notice.version})`} {...err("privacy")} />
          {e.privacy && <p id="privacy-error" role="alert" className="text-sm font-semibold text-danger">{e.privacy}</p>}
        </div>
      </fieldset>

      <FormError message={state.formError} />
      <SubmitButton pendingLabel="Saving…">Save and continue</SubmitButton>
    </form>
  );
}
