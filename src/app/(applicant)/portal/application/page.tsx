import type { Metadata } from "next";
import { startApplication } from "../actions";
import { ApplicationEditor } from "./application-editor";
import { SubmitButton } from "@/components/submit-button";
import { Alert, EmptyState, LinkButton } from "@/components/ui";
import { getAnswers, getChoices, getLatestApplication, getQuestions } from "@/lib/applicant/data";
import { requireApplicant } from "@/lib/auth/viewer";
import { withApplicant } from "@/lib/db/context";
import { applicantId } from "@/lib/applicant-id";
import { formatDateTime } from "@/lib/format";
import { getPublicData, openCycle } from "@/lib/public";

export const metadata: Metadata = { title: "Your application" };
export const dynamic = "force-dynamic";

export default async function ApplicationPage({ searchParams }: { searchParams: Promise<{ opened?: string }> }) {
  const viewer = await requireApplicant();
  const sp = await searchParams;
  const pub = await getPublicData();
  const data = await withApplicant(viewer.userId, async (tx) => {
    const app = await getLatestApplication(tx, viewer.userId);
    if (!app) return null;
    const [questions, answers, choices, [cycle], [editable]] = await Promise.all([
      getQuestions(tx, app.form_version_id),
      getAnswers(tx, app.id),
      getChoices(tx, app.id),
      tx<{ name: string; closes_at: Date | null; max_department_choices: number; choices_ranked: boolean }[]>`
        select name, closes_at, max_department_choices, choices_ranked from hub.cycles where id = ${app.cycle_id}`,
      tx<{ ok: boolean }[]>`select hub.application_editable(${app.id}) as ok`,
    ]);
    const tracks = await tx<{ id: string; name: string; department: string; description: string }[]>`
      select t.id, t.name, d.name as department, coalesce(nullif(t.description, ''), d.description) as description
      from hub.tracks t join hub.departments d on d.id = t.department_id
      where t.cycle_id = ${app.cycle_id} and t.status = 'active' order by d.name`;
    return { app, questions, answers, choices, cycle: cycle!, editable: !!editable?.ok, tracks };
  });

  if (!data) {
    const open = openCycle(pub.cycles);
    return (
      <div>
        <h1 className="mb-6 text-[2rem]">Your application</h1>
        <EmptyState title={open ? "You haven't started an application yet" : "Applications aren't open right now"}
          action={!open ? undefined : pub.invitesRequired ? <LinkButton href="/apply">Enter my application password</LinkButton>
            : <form action={startApplication}><SubmitButton>Start application</SubmitButton></form>}>
          {open ? `Applications for ${open.name} are open.` : "Check back when the next round opens."}
        </EmptyState>
      </div>
    );
  }

  const tz = pub.chapter.timezone;
  return (
    <div>
      <h1 className="text-[2rem]">Your application</h1>
      <p className="mt-1 text-ink-2">
        {data.cycle.name}
        {data.cycle.closes_at && <> · Closes {formatDateTime(data.cycle.closes_at, tz)}</>}
        {data.app.applicant_number && <> · Applicant ID {applicantId(data.app.applicant_number)}</>}
      </p>
      <div className="mt-6 space-y-4">
        {sp.opened && data.app.status === "draft" && (
          <Alert tone="success" title={`Your ${data.tracks.find((t) => t.id === data.choices[0]?.track_id)?.department ?? ""} application is ready.`.replace("  ", " ")}>
            Your answers save as you type, so you can come back to finish it. Submit it before the deadline.
          </Alert>
        )}
        {data.app.status === "withdrawn" && <Alert tone="info" title="This application was withdrawn." />}
        {data.app.status === "submitted" && data.editable && (
          <Alert tone="success" title="Submitted">
            You can keep editing until the deadline. Changes save as you type; select <strong>Update my submission</strong> when you&apos;re done.
          </Alert>
        )}
        {data.app.status === "submitted" && !data.editable && <Alert tone="info" title="Submitted">Applications are closed, so your answers can no longer change.</Alert>}
      </div>
      <div className="mt-8">
        <ApplicationEditor
          applicationId={data.app.id}
          status={data.app.status}
          editable={data.editable}
          maxChoices={data.cycle.max_department_choices}
          ranked={data.cycle.choices_ranked}
          departmentFromCode={!!data.app.invite_id}
          tracks={data.tracks}
          initialChoices={data.choices.map((c) => c.track_id)}
          questions={data.questions}
          initialAnswers={data.answers}
        />
      </div>
    </div>
  );
}
