import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui";

export interface CycleValues {
  name?: string; description?: string; opens_at?: string; closes_at?: string; interviews_start?: string; interviews_end?: string; decision_release_at?: string;
  max_department_choices?: number; hear_back_note?: string; choices_ranked?: boolean; interview_structure?: string; screening_enabled?: boolean; min_interviewers?: number;
  interview_minutes?: number; reschedule_limit?: number; reschedule_cutoff_hours?: number;
}

/** Shared cycle settings fields. Structure options (D9–D13) are configurable per cycle. */
export function CycleFields({ v = {} }: { v?: CycleValues }) {
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name" htmlFor="name"><Input id="name" name="name" defaultValue={v.name} required /></Field>
        <Field label="Description for applicants" htmlFor="description" optional><Textarea id="description" name="description" defaultValue={v.description} className="min-h-16" /></Field>
      </div>
      <Field label="When applicants will hear back" htmlFor="hear_back_note" hint="Shown on the home page and in every applicant's portal.">
        <Input id="hear_back_note" name="hear_back_note" maxLength={500} defaultValue={v.hear_back_note ?? "We'll email you after your interview, usually within two weeks."} />
      </Field>
      <fieldset className="grid gap-4 sm:grid-cols-3">
        <legend className="mb-2 font-bold">Dates (chapter time zone)</legend>
        <Field label="Applications open" htmlFor="opens_at"><Input id="opens_at" name="opens_at" type="datetime-local" defaultValue={v.opens_at} /></Field>
        <Field label="Applications close" htmlFor="closes_at"><Input id="closes_at" name="closes_at" type="datetime-local" defaultValue={v.closes_at} /></Field>
        <Field label="Target decision date" htmlFor="decision_release_at" optional hint="For the team only; applicants don't see it."><Input id="decision_release_at" name="decision_release_at" type="datetime-local" defaultValue={v.decision_release_at} /></Field>
        <Field label="Interviews start" htmlFor="interviews_start"><Input id="interviews_start" name="interviews_start" type="datetime-local" defaultValue={v.interviews_start} /></Field>
        <Field label="Interviews end" htmlFor="interviews_end"><Input id="interviews_end" name="interviews_end" type="datetime-local" defaultValue={v.interviews_end} /></Field>
      </fieldset>
      <fieldset className="grid gap-4 sm:grid-cols-3">
        <legend className="mb-2 font-bold">Structure</legend>
        <Field label="Departments an applicant can choose" htmlFor="max_department_choices">
          <Input id="max_department_choices" name="max_department_choices" type="number" min={1} max={10} defaultValue={v.max_department_choices ?? 4} />
        </Field>
        <Field label="Interview structure" htmlFor="interview_structure" hint="Combined keeps video and interviewer load lowest.">
          <Select id="interview_structure" name="interview_structure" defaultValue={v.interview_structure ?? "combined"}>
            <option value="combined">One combined interview, led by first choice</option>
            <option value="per_department" disabled>One interview per chosen department (later release)</option>
          </Select>
        </Field>
        <Field label="Interviewers per panel" htmlFor="min_interviewers" hint="Two is the safeguarding default.">
          <Select id="min_interviewers" name="min_interviewers" defaultValue={String(v.min_interviewers ?? 2)}>{[2, 3, 4, 1].map((n) => <option key={n} value={n}>{n}{n === 1 ? " (not recommended)" : ""}</option>)}</Select>
        </Field>
        <Field label="Interview length (minutes)" htmlFor="interview_minutes"><Input id="interview_minutes" name="interview_minutes" type="number" min={15} max={45} defaultValue={v.interview_minutes ?? 40} /></Field>
        <Field label="Reschedules allowed" htmlFor="reschedule_limit"><Input id="reschedule_limit" name="reschedule_limit" type="number" min={0} max={5} defaultValue={v.reschedule_limit ?? 2} /></Field>
        <Field label="Changes allowed until (hours before)" htmlFor="reschedule_cutoff_hours"><Input id="reschedule_cutoff_hours" name="reschedule_cutoff_hours" type="number" min={0} max={168} defaultValue={v.reschedule_cutoff_hours ?? 24} /></Field>
      </fieldset>
      <div className="flex flex-wrap gap-6">
        <Checkbox name="choices_ranked" defaultChecked={v.choices_ranked ?? true} label="Applicants rank their departments" />
        <Checkbox name="screening_enabled" defaultChecked={v.screening_enabled ?? false} label="Screen applications before inviting to interview" />
      </div>
      <p className="text-sm text-ink-3">The current release supports one interview round per applicant. Multiple rounds are planned for a later release.</p>
    </div>
  );
}
