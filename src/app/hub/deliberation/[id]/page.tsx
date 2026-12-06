import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { addEntryAction, changeDecisionAction, finalizeAction, proposeAction } from "../actions";
import { ActionForm } from "@/components/action-form";
import { Alert, Badge, Field, Input, PageHeader, Panel, Select, Textarea } from "@/components/ui";
import { hasRole, requireStaff } from "@/lib/auth/viewer";
import { withStaff } from "@/lib/db/context";
import { formatDateTime } from "@/lib/format";
import { deliberationDetail } from "@/lib/staff/deliberation";
import { disagreements, RECOMMENDATION_LABEL, splitRecommendation } from "@/lib/staff/interviews";

export const metadata: Metadata = { title: "Deliberation" };
export const dynamic = "force-dynamic";

const OUTCOME = { accept: "Accept", waitlist: "Waitlist", decline: "Decline" } as const;

export default async function DeliberationDetail({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await requireStaff({ roles: ["president", "department_lead", "coordinator"] });
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const d = await withStaff(viewer.userId, (tx) => deliberationDetail(tx, id));
  if (!d) notFound();
  const president = hasRole(viewer, "president");
  const leadTracks = d.choices.filter((c) => president || viewer.staff.roles.some((r) => r.role === "department_lead" && r.departmentId === c.department_id));

  return (
    <div className="space-y-6">
      <PageHeader title={d.app.applicant} back={{ href: "/hub/deliberation", label: "Deliberation" }}
        description={<>Departments: {d.choices.map((c) => `${c.rank ? c.rank + ". " : ""}${c.department}`).join(", ")} · <Link href={`/hub/applicants/${d.app.id}`}>Application</Link></>} />

      {d.conflicted && <Alert tone="warning" title="You declared a conflict of interest">You&apos;re recused from this applicant&apos;s deliberation.</Alert>}
      {!d.canSee && !d.conflicted && <Alert tone="info" title="Evaluation details are restricted">Your role doesn&apos;t include this applicant&apos;s scores. The President can grant temporary access for this cycle.</Alert>}

      {d.canSee && d.groups.map(({ interview, criteria, cards, panelNotes }) => {
        const flags = disagreements(cards, criteria);
        return (
          <Panel key={interview.id} title={`${interview.department} interview`} description={`${formatDateTime(interview.starts_at)} · ${cards.length} submitted ${cards.length === 1 ? "scorecard" : "scorecards"}`}>
            {(flags.length > 0 || splitRecommendation(cards)) && <div className="mb-4"><Alert tone="warning" title="Worth discussing">{flags.map((f) => `${f.criterion}: scores differ by ${f.spread}`).join("; ")}{splitRecommendation(cards) ? `${flags.length ? "; " : ""}recommendations are split` : ""}.</Alert></div>}
            {cards.length === 0 ? <p className="text-ink-3">No submitted scorecards yet.</p> : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[36rem] border-collapse text-left">
                  <thead>
                    <tr><th className="border-b border-line py-2 pr-4 text-sm text-ink-3">Criterion</th>{cards.map((c) => <th key={c.id} className="border-b border-line py-2 pr-4">{c.author}</th>)}</tr>
                  </thead>
                  <tbody>
                    {criteria.map((cr) => (
                      <tr key={cr.id} className="align-top">
                        <th scope="row" className="border-b border-line py-3 pr-4 font-semibold">{cr.name}</th>
                        {cards.map((c) => {
                          const s = c.scores.find((x) => x.criterion_id === cr.id);
                          return <td key={c.id} className="border-b border-line py-3 pr-4"><span className="text-xl font-bold">{s?.score ?? "—"}</span><p className="text-sm text-ink-2">{s?.evidence}</p></td>;
                        })}
                      </tr>
                    ))}
                    <tr><th scope="row" className="py-3 pr-4 font-semibold">Recommendation</th>{cards.map((c) => <td key={c.id} className="py-3 pr-4"><Badge tone={c.recommendation?.endsWith("yes") ? "leaf" : "neutral"}>{RECOMMENDATION_LABEL[c.recommendation ?? ""] ?? "—"}</Badge></td>)}</tr>
                  </tbody>
                </table>
              </div>
            )}
            {panelNotes.length > 0 && (
              <div className="mt-4 space-y-2">{panelNotes.map((n, i) => <div key={i} className="rounded-[var(--radius-control)] bg-sunken p-3"><p className="text-sm font-semibold">{n.author}</p><p className="whitespace-pre-wrap text-ink-2">{n.body}</p></div>)}</div>
            )}
          </Panel>
        );
      })}

      {d.canSee && d.reviews.length > 0 && (
        <Panel title="Screening reviews">
          <ul className="space-y-2">{d.reviews.map((r, i) => <li key={i}><span className="font-semibold">{r.reviewer}</span> ({r.department}) — {r.recommendation}: {r.note}</li>)}</ul>
        </Panel>
      )}

      {d.canSee && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Panel title="Discussion record" description="Summarize what was discussed and who took part. Recused members are not shown this page.">
            {d.entries.length === 0 ? <p className="mb-4 text-ink-3">No discussion recorded yet.</p> : (
              <ul className="mb-5 space-y-3">{d.entries.map((e, i) => <li key={i} className="border-l-[3px] border-leaf-tint pl-3"><p className="whitespace-pre-wrap">{e.summary}</p><p className="text-sm text-ink-3">{e.author} · {formatDateTime(e.created_at)}{e.participants && ` · with ${e.participants}`}</p></li>)}</ul>
            )}
            <ActionForm action={addEntryAction} submitLabel="Add to record" variant="secondary" hidden={{ application_id: d.app.id }}>
              <Field label="Summary" htmlFor="summary"><Textarea id="summary" name="summary" className="min-h-20" /></Field>
              <Field label="Who took part" htmlFor="participants" optional><Input id="participants" name="participants" /></Field>
            </ActionForm>
          </Panel>

          <Panel title="Proposals" description="Department leads propose; the President finalizes.">
            {d.proposals.length === 0 ? <p className="mb-4 text-ink-3">No proposals yet.</p> : (
              <ul className="mb-5 space-y-3">{d.proposals.map((p, i) => <li key={i}><p><Badge tone={p.outcome === "accept" ? "leaf" : p.outcome === "waitlist" ? "pollen" : "neutral"}>{OUTCOME[p.outcome as keyof typeof OUTCOME]}</Badge> {p.department && <span className="text-ink-2">{p.department}</span>}</p><p className="mt-1 text-ink-2">{p.rationale}</p><p className="text-sm text-ink-3">{p.author} · {formatDateTime(p.created_at)}</p></li>)}</ul>
            )}
            {leadTracks.length > 0 && !d.decision && (
              <ActionForm action={proposeAction} submitLabel="Propose decision" variant="secondary" hidden={{ application_id: d.app.id }}>
                <OutcomeFields tracks={leadTracks} idPrefix="propose" />
              </ActionForm>
            )}
          </Panel>
        </div>
      )}

      {president && d.canSee && (
        <Panel title={d.decision ? "Final decision" : "Finalize decision"} description={d.decision ? undefined : "Only the President can finalize. The decision stays private until the scheduled release."}>
          {d.decision ? (
            <div className="space-y-4">
              <p className="text-lg"><Badge tone={d.decision.outcome === "accept" ? "leaf" : d.decision.outcome === "waitlist" ? "pollen" : "neutral"}>{OUTCOME[d.decision.outcome as keyof typeof OUTCOME]}</Badge>
                {d.decision.track_id && <span className="ml-2">{d.choices.find((c) => c.track_id === d.decision!.track_id)?.department}</span>}
                <span className="ml-2 text-sm text-ink-3">version {d.decision.version} · {d.decision.released_at ? `released ${formatDateTime(d.decision.released_at)}` : "not released"}</span></p>
              {d.rationale && <p className="text-ink-2">{d.rationale}</p>}
              {d.changes.length > 0 && (
                <div><p className="font-semibold">History</p><ul className="mt-1 space-y-1 text-sm">{d.changes.map((c, i) => <li key={i}>{formatDateTime(c.created_at)}: {c.before.outcome} → {c.after.outcome} — {c.reason}</li>)}</ul></div>
              )}
              <details className="rounded-[var(--radius-control)] border border-line p-3">
                <summary className="cursor-pointer font-semibold">Change this decision</summary>
                <div className="mt-3">
                  {d.decision.released_at && <div className="mb-3"><Alert tone="warning">This decision has been released. The applicant will be notified of the change.</Alert></div>}
                  <ActionForm action={changeDecisionAction} submitLabel="Change decision" variant="danger" hidden={{ decision_id: d.decision.id, application_id: d.app.id }}>
                    <OutcomeFields tracks={d.choices} idPrefix="change" />
                    <Field label="Why is it changing?" htmlFor="reason"><Input id="reason" name="reason" /></Field>
                  </ActionForm>
                </div>
              </details>
            </div>
          ) : (
            <ActionForm action={finalizeAction} submitLabel="Finalize decision" hidden={{ application_id: d.app.id }}>
              <OutcomeFields tracks={d.choices} withRank idPrefix="final" />
            </ActionForm>
          )}
        </Panel>
      )}
    </div>
  );
}

function OutcomeFields({ tracks, withRank, idPrefix }: { tracks: { track_id: string; department: string }[]; withRank?: boolean; idPrefix: string }) {
  return (
    <>
      <fieldset>
        <legend className="font-semibold">Outcome</legend>
        <div className="mt-2 flex flex-wrap gap-4">{Object.entries(OUTCOME).map(([v, l]) => <label key={v} className="flex items-center gap-2"><input type="radio" name="outcome" value={v} className="size-5 accent-[var(--color-leaf)]" />{l}</label>)}</div>
      </fieldset>
      <Field label="Department" htmlFor={`${idPrefix}-track`} hint="Required when accepting.">
        <Select id={`${idPrefix}-track`} name="track_id" defaultValue=""><option value="">—</option>{tracks.map((t) => <option key={t.track_id} value={t.track_id}>{t.department}</option>)}</Select>
      </Field>
      {withRank && <Field label="Waitlist position" htmlFor={`${idPrefix}-rank`} optional><Input id={`${idPrefix}-rank`} name="waitlist_rank" type="number" min={1} className="max-w-28" /></Field>}
      <Field label="Rationale" htmlFor={`${idPrefix}-rationale`} hint="Cite the evidence from scorecards and the discussion."><Textarea id={`${idPrefix}-rationale`} name="rationale" className="min-h-24" /></Field>
    </>
  );
}
