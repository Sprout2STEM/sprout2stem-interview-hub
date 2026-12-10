"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { sendGuardianRequest } from "@/lib/applicant/guardian";
import { currentNotice } from "@/lib/applicant/privacy";
import { getViewer } from "@/lib/auth/viewer";
import { INVITE_COOKIE } from "@/lib/access-code";
import { AGE_COOKIE } from "@/lib/constants";
import { encryptField, hashGuardianEmail } from "@/lib/crypto";
import { withApplicant } from "@/lib/db/context";

export interface ProfileFormState {
  errors: Record<string, string>;
  formError: string | null;
  /** What the applicant typed, so a validation error never wipes the form. */
  values?: Record<string, string | string[]>;
  attempt?: number;
}

const ACCOMMODATIONS = ["Extra time", "Captions or written questions", "Quiet room (in person)", "Flexible scheduling", "Something else"];

const schema = z.object({
  first_name: z.string({ error: "Enter your first name." }).trim().min(1, "Enter your first name.").max(100),
  last_name: z.string({ error: "Enter your last name." }).trim().min(1, "Enter your last name.").max(100),
  preferred_name: z.string().trim().max(100).optional(),
  pronouns: z.string().trim().max(40).optional(),
  school: z.string().trim().max(200).optional(),
  grade_level: z.string().trim().max(40).optional(),
  age_group: z.enum(["13_17", "18_plus"], { error: "Choose your age group." }),
  accommodations: z.array(z.enum(ACCOMMODATIONS as [string, ...string[]])).default([]),
  accommodation_detail: z.string().trim().max(1000).optional(),
  guardian_name: z.string().trim().max(200).optional(),
  guardian_email: z.string().trim().max(254).optional(),
  privacy: z.literal("on", { error: "Read and accept the privacy notice to continue." }),
});

export async function createProfile(prev: ProfileFormState, form: FormData): Promise<ProfileFormState> {
  const viewer = await getViewer();
  if (!viewer) redirect("/sign-in");
  if (viewer.staff) redirect("/hub");

  const raw = {
    ...Object.fromEntries([...form.entries()].filter(([k]) => k !== "accommodations")),
    accommodations: form.getAll("accommodations"),
  };
  for (const k of Object.keys(raw)) if ((raw as Record<string, unknown>)[k] === "") delete (raw as Record<string, unknown>)[k];
  const parsed = schema.safeParse(raw);
  const errors: Record<string, string> = {};
  if (!parsed.success) {
    for (const issue of parsed.error.issues) errors[String(issue.path[0])] ??= issue.message;
  }
  const data = parsed.success ? parsed.data : null;
  if (data?.age_group === "13_17") {
    if (!data.guardian_name || data.guardian_name.length < 2) errors.guardian_name = "Enter a parent or guardian's name.";
    const email = z.email().safeParse(data.guardian_email ?? "");
    if (!email.success) errors.guardian_email = "Enter a parent or guardian's email address.";
    else if (email.data.toLowerCase() === viewer.email) errors.guardian_email = "Use a parent or guardian's own email, not yours.";
  }
  if (!data || Object.keys(errors).length) {
    const values: Record<string, string | string[]> = { accommodations: form.getAll("accommodations").filter((x): x is string => typeof x === "string") };
    for (const [k, v] of form.entries()) if (k !== "accommodations" && typeof v === "string") values[k] = v.slice(0, 1000);
    return { errors, formError: "Check the highlighted fields.", values, attempt: (prev.attempt ?? 0) + 1 };
  }

  await withApplicant(viewer.userId, async (tx) => {
    const notice = await currentNotice(tx, data.age_group === "13_17" ? "teen" : "applicant");
    const summary = data.accommodations.length ? data.accommodations.join(", ").slice(0, 200) : null;
    await tx`
      insert into hub.applicant_profiles (user_id, first_name, last_name, preferred_name, pronouns, school, grade_level, age_group,
        contact_email, accommodation_requested, accommodation_summary, privacy_notice_version, privacy_accepted_at)
      values (${viewer.userId}, ${data.first_name}, ${data.last_name}, ${data.preferred_name ?? null}, ${data.pronouns ?? null},
        ${data.school ?? null}, ${data.grade_level ?? null}, ${data.age_group}, ${viewer.email}, ${data.accommodations.length > 0},
        ${summary}, ${notice.version}, now())
      on conflict (user_id) do nothing`;
    if (data.accommodation_detail) {
      await tx`insert into hub.applicant_accommodations (applicant_user_id, detail_enc)
               values (${viewer.userId}, ${encryptField(data.accommodation_detail)})
               on conflict (applicant_user_id) do update set detail_enc = excluded.detail_enc, updated_at = now()`;
    }
    await tx`insert into hub.consent_records (chapter_id, user_id, kind, notice_version, meta)
             values (hub.chapter(), ${viewer.userId}, 'privacy_notice', ${notice.version}, ${tx.json({ audience: notice.audience, status: notice.status })})`;
    if (data.age_group === "13_17") {
      const email = data.guardian_email!.toLowerCase();
      await tx`insert into hub.guardian_contacts (applicant_user_id, name_enc, email_enc, email_hash)
               values (${viewer.userId}, ${encryptField(data.guardian_name!)}, ${encryptField(email)}, ${hashGuardianEmail(email)})
               on conflict (applicant_user_id) do update set name_enc = excluded.name_enc, email_enc = excluded.email_enc,
                 email_hash = excluded.email_hash, updated_at = now()`;
    }
    await tx`select hub.audit('applicant.profile_created', 'applicant', ${viewer.userId})`;
  });
  if (data.age_group === "13_17") await sendGuardianRequest(viewer.userId);
  const jar = await cookies();
  jar.delete(AGE_COOKIE);
  // Came with an application password: open that department's application next.
  if (jar.get(INVITE_COOKIE)) redirect("/apply/continue");
  redirect("/portal?welcome=1");
}
