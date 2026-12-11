import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { deleteRequestAction, setHandledAction } from "../../actions";
import { DeleteRequestButton } from "../../forms";
import { startCallAction } from "@/app/admin/calls/actions";
import { SubmitButton } from "@/components/submit-button";
import { Badge, KeyValue, Panel } from "@/components/ui";
import { requireAdmin } from "@/lib/admin/auth";
import { withApplicant } from "@/lib/db/context";
import { formatDateTime } from "@/lib/format";
import { formatReference } from "@/lib/open-requests/reference";

export const metadata: Metadata = { title: "Interview request" };

interface Detail {
  id: string; reference: string; first_name: string; last_name: string; email: string; grade: string; school: string | null;
  age_group: string; guardian_email: string | null; department: string; available_times: string;
  answers: { label: string; answer: unknown }[]; privacy_notice_version: string | null; handled_at: Date | null; created_at: Date;
}

function answerText(a: unknown): string {
  if (Array.isArray(a)) return a.join(", ");
  if (a === "yes") return "Yes";
  if (a === "no") return "No";
  return String(a ?? "");
}

export default async function RequestPage({ params }: { params: Promise<{ id: string }> }) {
  const hash = await requireAdmin();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const [r] = await withApplicant(null, (tx) => tx<Detail[]>`select * from hub.admin_get_request(${hash}, ${id})`);
  if (!r) notFound();
  const name = `${r.first_name} ${r.last_name}`;

  return (
    <div className="space-y-6">
      <div>
        <Link href="/admin" className="mb-2 inline-block text-sm text-ink-3 no-underline hover:text-ink">‹ All requests</Link>
        <h1 className="text-[1.75rem] sm:text-[2rem]">{name}</h1>
        <p className="mt-1.5 flex flex-wrap items-center gap-3 text-ink-2">
          <span className="font-mono">{formatReference(r.reference)}</span>
          <Badge tone={r.handled_at ? "neutral" : "sky"}>{r.handled_at ? "Handled" : "New"}</Badge>
        </p>
      </div>

      <Panel title="Details">
        <KeyValue
          items={[
            ["Email", <a key="e" href={`mailto:${r.email}`}>{r.email}</a>],
            ["Department", r.department],
            ["Grade", r.grade],
            ["School", r.school ?? "Not given"],
            ["Age group", r.age_group === "13_17" ? "13 to 17" : "18 or older"],
            ...(r.guardian_email ? [["Parent or guardian", <a key="g" href={`mailto:${r.guardian_email}`}>{r.guardian_email}</a>] as [string, React.ReactNode]] : []),
            ["When they're free", r.available_times],
            ["Received", formatDateTime(r.created_at)],
          ]}
        />
      </Panel>

      <Panel title="Answers">
        {r.answers.length === 0 ? (
          <p className="text-ink-3">No answers.</p>
        ) : (
          <dl className="space-y-5">
            {r.answers.map((a, i) => (
              <div key={i}>
                <dt className="font-semibold">{a.label}</dt>
                <dd className="mt-1 whitespace-pre-wrap text-ink-2">{answerText(a.answer)}</dd>
              </div>
            ))}
          </dl>
        )}
      </Panel>

      <div className="flex flex-wrap items-center gap-4">
        <form action={startCallAction}>
          <input type="hidden" name="request" value={r.id} />
          <SubmitButton pendingLabel="Opening the call…">Start interview call</SubmitButton>
        </form>
        <form action={setHandledAction}>
          <input type="hidden" name="id" value={r.id} />
          <input type="hidden" name="handled" value={r.handled_at ? "false" : "true"} />
          <SubmitButton variant="secondary" pendingLabel="Saving…">{r.handled_at ? "Mark as new" : "Mark as handled"}</SubmitButton>
        </form>
        <DeleteRequestButton id={r.id} action={deleteRequestAction} />
      </div>
    </div>
  );
}
