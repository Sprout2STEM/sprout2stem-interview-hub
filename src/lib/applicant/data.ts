import "server-only";
import { z } from "zod";
import { withApplicant, type Tx } from "@/lib/db/context";

export interface Profile {
  user_id: string;
  first_name: string;
  last_name: string;
  preferred_name: string | null;
  pronouns: string | null;
  school: string | null;
  grade_level: string | null;
  age_group: "13_17" | "18_plus";
  contact_email: string;
  accommodation_requested: boolean;
  accommodation_summary: string | null;
  privacy_notice_version: string | null;
  privacy_accepted_at: Date | null;
}

export interface ApplicationRow {
  id: string;
  cycle_id: string;
  form_version_id: string;
  status: "draft" | "submitted" | "withdrawn";
  submitted_at: Date | null;
  withdrawn_at: Date | null;
  updated_at: Date;
  /** Only filled by getLatestApplication. */
  applicant_number?: string | null;
  invite_id?: string | null;
}

export interface Question {
  id: string;
  track_id: string | null;
  position: number;
  kind: "short_text" | "long_text" | "single_choice" | "multi_choice" | "yes_no" | "url";
  label: string;
  help_text: string;
  required: boolean;
  options: string[];
  max_length: number | null;
}

export type ApplicantStatus =
  | "draft" | "under_review" | "interview_invited" | "interview_scheduled" | "interview_completed" | "decision_released" | "withdrawn";

export async function getProfile(tx: Tx, userId: string): Promise<Profile | null> {
  const [p] = await tx<Profile[]>`
    select user_id, first_name, last_name, preferred_name, pronouns, school, grade_level, age_group, contact_email,
           accommodation_requested, accommodation_summary, privacy_notice_version, privacy_accepted_at
    from hub.applicant_profiles where user_id = ${userId}`;
  return p ?? null;
}

export async function getApplication(tx: Tx, userId: string, cycleId: string): Promise<ApplicationRow | null> {
  const [a] = await tx<ApplicationRow[]>`
    select id, cycle_id, form_version_id, status, submitted_at, withdrawn_at, updated_at
    from hub.applications where applicant_user_id = ${userId} and cycle_id = ${cycleId}`;
  return a ?? null;
}

export async function getLatestApplication(tx: Tx, userId: string): Promise<ApplicationRow | null> {
  const [a] = await tx<ApplicationRow[]>`
    select id, cycle_id, form_version_id, status, submitted_at, withdrawn_at, updated_at, applicant_number::text, invite_id
    from hub.applications where applicant_user_id = ${userId} order by created_at desc limit 1`;
  return a ?? null;
}

export async function applicantStatus(tx: Tx, applicationId: string): Promise<ApplicantStatus> {
  const [row] = await tx<{ status: ApplicantStatus }[]>`select hub.applicant_status(${applicationId}) as status`;
  return row!.status;
}

export async function getQuestions(tx: Tx, formVersionId: string): Promise<Question[]> {
  return tx<Question[]>`
    select id, track_id, position, kind, label, help_text, required, options, max_length
    from hub.form_questions where form_version_id = ${formVersionId} order by position`;
}

export async function getAnswers(tx: Tx, applicationId: string): Promise<Record<string, unknown>> {
  const rows = await tx<{ question_id: string; value: unknown }[]>`
    select question_id, value from hub.application_answers where application_id = ${applicationId}`;
  return Object.fromEntries(rows.map((r) => [r.question_id, r.value]));
}

export async function getChoices(tx: Tx, applicationId: string): Promise<{ track_id: string; rank: number | null }[]> {
  return tx<{ track_id: string; rank: number | null }[]>`
    select track_id, rank from hub.application_choices where application_id = ${applicationId} order by rank nulls last`;
}

/** Validates an answer value against its question definition. Returns the normalized value or an error. */
export function validateAnswer(q: Question, raw: unknown): { ok: true; value: unknown } | { ok: false; error: string } {
  const limit = q.max_length ?? (q.kind === "long_text" ? 3000 : 300);
  switch (q.kind) {
    case "short_text":
    case "long_text": {
      const r = z.string().max(limit, { error: `Keep this under ${limit} characters.` }).safeParse(typeof raw === "string" ? raw : "");
      return r.success ? { ok: true, value: r.data } : { ok: false, error: r.error.issues[0]!.message };
    }
    case "url": {
      const s = typeof raw === "string" ? raw.trim() : "";
      if (s === "") return { ok: true, value: "" };
      const r = z.url({ protocol: /^https?$/, error: "Enter a full link starting with https://" }).max(500).safeParse(s);
      return r.success ? { ok: true, value: r.data } : { ok: false, error: r.error.issues[0]!.message };
    }
    case "yes_no":
      return raw === "yes" || raw === "no" || raw === "" ? { ok: true, value: raw } : { ok: false, error: "Choose yes or no." };
    case "single_choice":
      return raw === "" || (typeof raw === "string" && q.options.includes(raw)) ? { ok: true, value: raw } : { ok: false, error: "Choose one of the options." };
    case "multi_choice":
      return Array.isArray(raw) && raw.every((v) => typeof v === "string" && q.options.includes(v))
        ? { ok: true, value: raw }
        : { ok: false, error: "Choose from the listed options." };
  }
}

export async function saveAnswer(userId: string, applicationId: string, questionId: string, raw: unknown): Promise<{ ok: true; savedAt: Date } | { ok: false; error: string }> {
  return withApplicant(userId, async (tx) => {
    const [app] = await tx<{ form_version_id: string }[]>`select form_version_id from hub.applications where id = ${applicationId}`;
    if (!app) return { ok: false as const, error: "Application not found." };
    const [q] = await tx<Question[]>`
      select id, track_id, position, kind, label, help_text, required, options, max_length
      from hub.form_questions where id = ${questionId} and form_version_id = ${app.form_version_id}`;
    if (!q) return { ok: false as const, error: "Question not found." };
    const v = validateAnswer(q, raw);
    if (!v.ok) return { ok: false as const, error: v.error };
    const [editable] = await tx<{ ok: boolean }[]>`select hub.application_editable(${applicationId}) as ok`;
    if (!editable?.ok) return { ok: false as const, error: "This application can no longer be edited." };
    const [row] = await tx<{ updated_at: Date }[]>`
      insert into hub.application_answers (chapter_id, application_id, question_id, value)
      values (hub.chapter(), ${applicationId}, ${questionId}, ${tx.json(v.value as never)})
      on conflict (application_id, question_id) do update set value = excluded.value, updated_at = now()
      returning updated_at`;
    return { ok: true as const, savedAt: row!.updated_at };
  });
}

export async function saveChoices(userId: string, applicationId: string, trackIds: string[]): Promise<{ ok: true } | { ok: false; error: string }> {
  return withApplicant(userId, async (tx) => {
    const [app] = await tx<{ cycle_id: string }[]>`select cycle_id from hub.applications where id = ${applicationId}`;
    if (!app) return { ok: false as const, error: "Application not found." };
    const [cycle] = await tx<{ max_department_choices: number; choices_ranked: boolean }[]>`
      select max_department_choices, choices_ranked from hub.cycles where id = ${app.cycle_id}`;
    const unique = [...new Set(trackIds)];
    if (unique.length < 1) return { ok: false as const, error: "Choose at least one department." };
    if (unique.length > cycle!.max_department_choices) return { ok: false as const, error: `Choose up to ${cycle!.max_department_choices}.` };
    const valid = await tx<{ id: string }[]>`select id from hub.tracks where cycle_id = ${app.cycle_id} and status = 'active' and id = any(${unique}::uuid[])`;
    if (valid.length !== unique.length) return { ok: false as const, error: "One of those departments isn't recruiting in this round." };
    const [editable] = await tx<{ ok: boolean }[]>`select hub.application_editable(${applicationId}) as ok`;
    if (!editable?.ok) return { ok: false as const, error: "This application can no longer be edited." };
    await tx`delete from hub.application_choices where application_id = ${applicationId}`;
    for (const [i, trackId] of unique.entries()) {
      await tx`insert into hub.application_choices (chapter_id, application_id, track_id, rank)
               values (hub.chapter(), ${applicationId}, ${trackId}, ${cycle!.choices_ranked ? i + 1 : null})`;
    }
    return { ok: true as const };
  });
}

export function displayName(p: Pick<Profile, "first_name" | "preferred_name">): string {
  return p.preferred_name?.trim() || p.first_name;
}

export function friendlyDbError(message: string): string {
  if (message.includes("department_set_by_code")) return "Your department comes from your application password, so it can't be changed here. Ask the Sprout2STEM team if it's wrong.";
  if (message.includes("validation: choices")) return "Choose your departments before submitting.";
  if (message.includes("validation: ranking")) return "Put your departments in order before submitting.";
  if (message.includes("required answers missing")) return "Some required questions still need an answer.";
  if (message.includes("validation: privacy")) return "Accept the privacy notice in your profile before submitting.";
  if (message.includes("invalid_state: closed")) return "Applications for this round are closed.";
  if (message.includes("invalid_state: withdrawn")) return "This application was withdrawn.";
  if (message.includes("slot_unavailable")) return "That time was just taken. Choose another time.";
  if (message.includes("slot_too_soon")) return "That time is too soon. Choose a time at least two hours from now.";
  if (message.includes("reschedule_limit")) return "You've reached the reschedule limit. Contact the recruitment team for help.";
  if (message.includes("reschedule_cutoff")) return "It's too close to your interview to change it online. Contact the recruitment team.";
  if (message.includes("guardian_ack_required")) return "A parent or guardian needs to acknowledge the interview before you can join.";
  if (message.includes("room_closed")) return "The interview room opens 15 minutes before your interview.";
  if (message.includes("not_invited")) return "You'll be able to book once you're invited to interview.";
  if (message.includes("already_booked")) return "You already have an interview booked.";
  if (message.includes("rate_limited")) return "Please wait before trying again.";
  if (message.includes("submit your application first")) return "Submit your application before requesting an interview.";
  if (message.includes("already been answered")) return "The recruitment team already answered your interview request.";
  const validation = message.match(/validation: (.+)$/)?.[1];
  if (validation && /^(tell us|choose online)/.test(validation)) return validation.charAt(0).toUpperCase() + validation.slice(1) + ".";
  return "Something went wrong. Try again, and contact the recruitment team if it keeps happening.";
}
