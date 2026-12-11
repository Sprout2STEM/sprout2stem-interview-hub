import { z } from "zod";
import type { OpenForm, Question } from "./types";

/** What the open request form sent, before checking. */
export interface RawOpenRequest {
  age: string;
  firstName: string;
  lastName: string;
  email: string;
  grade: string;
  school: string;
  guardianEmail: string;
  track: string;
  times: string;
  privacy: boolean;
  /** Question id → answer (a string, or a list for multiple choice). */
  answers: Record<string, unknown>;
}

export interface CleanOpenRequest {
  ageGroup: "13_17" | "18_plus";
  firstName: string;
  lastName: string;
  email: string;
  grade: string;
  school: string | null;
  guardianEmail: string | null;
  trackId: string;
  times: string;
  /** Only the answered questions that belong to the chosen department (and the shared ones). */
  answers: Record<string, unknown>;
  /** For the team email, in form order. */
  answerList: { label: string; answer: string }[];
}

export type ValidationResult =
  | { ok: true; value: CleanOpenRequest }
  | { ok: false; error: string; fieldErrors: Record<string, string> };

const EMAIL = z.email().max(254);

/** The questions someone applying to this department answers: the shared ones, then the department's. */
export function questionsFor(form: OpenForm, trackId: string): Question[] {
  return [...form.shared, ...(form.byTrack[trackId] ?? [])];
}

function isEmpty(v: unknown): boolean {
  return v === undefined || v === null || (typeof v === "string" && v.trim() === "") || (Array.isArray(v) && v.length === 0);
}

/** Checks one answer like the application form did. Returns the error message, or null. */
function answerProblem(q: Question, v: unknown): string | null {
  const limit = q.max_length ?? (q.kind === "long_text" ? 3000 : 300);
  switch (q.kind) {
    case "multi_choice":
      return Array.isArray(v) && v.every((x) => typeof x === "string" && q.options.includes(x)) ? null : "Choose from the listed options.";
    case "single_choice":
      return typeof v === "string" && q.options.includes(v) ? null : "Choose one of the options.";
    case "yes_no":
      return v === "yes" || v === "no" ? null : "Choose yes or no.";
    case "url":
      return typeof v === "string" && v.length <= 500 && /^https?:\/\/\S+$/.test(v.trim()) ? null : "Enter a full link starting with https://";
    default:
      if (typeof v !== "string") return "Answer this question.";
      return v.length > limit ? `Keep this under ${limit} characters.` : null;
  }
}

function display(q: Question, v: unknown): string {
  if (Array.isArray(v)) return v.join(", ");
  if (q.kind === "yes_no") return v === "yes" ? "Yes" : "No";
  return String(v).trim();
}

/** One-line fields (names, grade, school) end up in email subjects and headings: no line breaks or tabs. */
const oneLine = (s: string) => (s ?? "").replace(/[\s\u0000-\u001f\u007f]+/g, " ").trim();

export function validateOpenRequest(form: OpenForm, input: RawOpenRequest): ValidationResult {
  const fieldErrors: Record<string, string> = {};
  const trim = oneLine;

  if (input.age !== "13_17" && input.age !== "18_plus") fieldErrors.age = "Choose your age group.";
  if (!trim(input.firstName) || trim(input.firstName).length > 100) fieldErrors.first_name = "Enter your first name.";
  if (!trim(input.lastName) || trim(input.lastName).length > 100) fieldErrors.last_name = "Enter your last name.";
  const email = trim(input.email).toLowerCase();
  if (!EMAIL.safeParse(email).success) fieldErrors.email = "Enter a valid email address, like name@example.com.";
  if (!trim(input.grade) || trim(input.grade).length > 40) fieldErrors.grade = "Enter your grade.";
  if (trim(input.school).length > 200) fieldErrors.school = "Keep this under 200 characters.";
  const guardian = trim(input.guardianEmail).toLowerCase();
  if (input.age === "13_17" && !EMAIL.safeParse(guardian).success) fieldErrors.guardian_email = "Enter a parent or guardian's email address.";
  const track = form.tracks.find((t) => t.id === input.track);
  if (!track) fieldErrors.track = "Choose a department.";
  const times = (input.times ?? "").trim(); // several lines are fine here: it only goes in the email body
  if (times.length < 3 || times.length > 1000) fieldErrors.times = "Tell us which days and times work for you.";
  if (!input.privacy) fieldErrors.privacy = "Tick the box to say you've read the privacy notice.";

  const answers: Record<string, unknown> = {};
  const answerList: { label: string; answer: string }[] = [];
  for (const q of track ? questionsFor(form, track.id) : form.shared) {
    const v = input.answers[q.id];
    if (isEmpty(v)) {
      if (q.required) fieldErrors[`q_${q.id}`] = "Answer this question.";
      continue;
    }
    const problem = answerProblem(q, v);
    if (problem) {
      fieldErrors[`q_${q.id}`] = problem;
      continue;
    }
    answers[q.id] = typeof v === "string" ? v.trim() : v;
    answerList.push({ label: q.label, answer: display(q, v) });
  }

  if (Object.keys(fieldErrors).length) return { ok: false, error: "Check the highlighted fields.", fieldErrors };
  return {
    ok: true,
    value: {
      ageGroup: input.age as "13_17" | "18_plus",
      firstName: trim(input.firstName),
      lastName: trim(input.lastName),
      email,
      grade: trim(input.grade),
      school: trim(input.school) || null,
      guardianEmail: input.age === "13_17" ? guardian : null,
      trackId: track!.id,
      times,
      answers,
      answerList,
    },
  };
}

/** Reads the open request form. Answers come from fields named q_<questionId> (several for multiple choice). */
export function rawFromFormData(fd: FormData, form: OpenForm): RawOpenRequest {
  const text = (name: string) => {
    const v = fd.get(name);
    return typeof v === "string" ? v : "";
  };
  const track = text("track");
  const answers: Record<string, unknown> = {};
  for (const q of questionsFor(form, track)) {
    const key = `q_${q.id}`;
    if (q.kind === "multi_choice") {
      const all = fd.getAll(key).filter((v): v is string => typeof v === "string");
      if (all.length) answers[q.id] = all;
    } else if (fd.has(key)) {
      answers[q.id] = text(key);
    }
  }
  return {
    age: text("age"),
    firstName: text("first_name"),
    lastName: text("last_name"),
    email: text("email"),
    grade: text("grade"),
    school: text("school"),
    guardianEmail: text("guardian_email"),
    track,
    times: text("times"),
    privacy: text("privacy") === "on",
    answers,
  };
}
