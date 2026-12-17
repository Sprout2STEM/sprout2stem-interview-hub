import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { deleteRequestAction, setHandledAction } from "../../actions";
import { DeleteRequestButton } from "../../forms";
import { emailInviteAction, newTeamLinkAction, startCallAction } from "@/app/admin/calls/actions";
import { CallLinks } from "@/components/call/call-links";
import { inviteUrl, teamInviteUrl } from "@/lib/call/keys";
import { joinIsOver } from "@/lib/call/window";
import { cancelBookingAsTeamAction, sendBookingLinkAction } from "../../times/actions";
import { ConfirmSubmit } from "../../times/confirm-submit";
import { deleteScorecardAction } from "../actions";
import { DecisionForm } from "./decision-form";
import { ScorecardForm, type Criterion, type ScorecardValues } from "./scorecard-form";
import { formatSlot, zoneName } from "@/lib/booking/time";
import { Bloom } from "@/components/bloom";
import { Petals } from "@/components/fx/petals";
import { SubmitButton } from "@/components/submit-button";
import { Alert, Badge, KeyValue, LinkButton, Panel, Table, td, th } from "@/components/ui";
import { requireAdmin } from "@/lib/admin/auth";
import { withApplicant } from "@/lib/db/context";
import { OUTCOME_LABEL, type Outcome } from "@/lib/decisions/emails";
import { formatDateTime } from "@/lib/format";
import { formatReference } from "@/lib/open-requests/reference";
import { requestNow } from "@/lib/time";

export const metadata: Metadata = { title: "Interview request" };

interface Detail {
  id: string; reference: string; first_name: string; last_name: string; email: string; grade: string; school: string | null;
  age_group: string; guardian_email: string | null; department: string; available_times: string;
  answers: { label: string; answer: unknown }[]; privacy_notice_version: string | null; handled_at: Date | null; created_at: Date;
}
interface Booking { slot_id: string | null; starts_at: Date | null; ends_at: Date | null; call_id: string | null; call_status: string | null; has_booking_link: boolean }
interface RubricRow { rubric_name: string; criterion_id: string; name: string; description: string; levels: { level: number; descriptor: string }[] }
interface KitRow { position: number; prompt: string; guidance: string; minutes: number }
interface Card {
  id: string; scorer_name: string; status: "draft" | "submitted"; recommendation: string | null; summary: string;
  updated_at: Date; submitted_at: Date | null; scores: { criterion_id: string; score: number | null; note: string }[];
}
interface DecisionRow { outcome: Outcome | null; note: string; decided_at: Date | null; submitted: number; needed: number }

const RECOMMENDATION: Record<string, string> = { strong_yes: "Strong yes", yes: "Yes", no: "No", strong_no: "Strong no" };
const OUTCOME_TONE: Record<Outcome, "leaf" | "pollen" | "neutral"> = { accept: "leaf", waitlist: "pollen", decline: "neutral" };

function answerText(a: unknown): string {
  if (Array.isArray(a)) return a.join(", ");
  if (a === "yes") return "Yes";
  if (a === "no") return "No";
  return String(a ?? "");
}

const average = (values: (number | null | undefined)[]) => {
  const n = values.filter((v): v is number => typeof v === "number");
  return n.length ? (n.reduce((a, b) => a + b, 0) / n.length).toFixed(1) : "–";
};

export default async function RequestPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ sent?: string; edit?: string }> }) {
  const hash = await requireAdmin();
  const { id } = await params;
  const { sent, edit } = await searchParams;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const data = await withApplicant(null, async (tx) => {
    const [r] = await tx<Detail[]>`select * from hub.admin_get_request(${hash}, ${id})`;
    const [booking] = await tx<Booking[]>`select * from hub.admin_request_booking(${hash}, ${id})`;
    const [c] = await tx<{ timezone: string }[]>`select timezone from hub.chapters where id = hub.chapter()`;
    const rubric = await tx<RubricRow[]>`select * from hub.admin_request_rubric(${hash}, ${id})`;
    const kit = await tx<KitRow[]>`select * from hub.admin_request_kit(${hash}, ${id})`;
    const cards = await tx<Card[]>`select * from hub.admin_list_scorecards(${hash}, ${id})`;
    const [decision] = await tx<DecisionRow[]>`select * from hub.admin_get_decision(${hash}, ${id})`;
    const [link] = booking?.call_id ? await tx<{ v: number }[]>`select hub.admin_team_link_version(${hash}, ${booking.call_id}) as v` : [];
    const notes = await tx<{ author: string; body: string; updated_at: Date }[]>`select * from hub.admin_call_notes(${hash}, ${id})`;
    return { r, booking, tz: c!.timezone, rubric, kit, cards, decision, teamLinkVersion: link?.v ?? 0, notes };
  });
  const { r, booking, tz, rubric, kit, cards, decision, teamLinkVersion, notes } = data;
  const joinOver = joinIsOver(booking?.ends_at, requestNow());
  if (!r || !booking || !decision) notFound();
  const name = `${r.first_name} ${r.last_name}`;
  const criteria: Criterion[] = rubric.map((c) => ({ id: c.criterion_id, name: c.name, description: c.description, levels: c.levels }));
  const submitted = cards.filter((c) => c.status === "submitted");
  const decided = !!decision.outcome;
  const editing = cards.find((c) => c.id === edit);
  const initial: ScorecardValues | undefined = editing && {
    scorer: editing.scorer_name,
    scores: Object.fromEntries(editing.scores.map((s) => [s.criterion_id, { score: s.score, note: s.note }])),
    recommendation: editing.recommendation,
    summary: editing.summary,
  };
  // A decision sent moments ago (this page re-rendering after Send) gets a flower that grows once.
  const justDecided = !!decision.decided_at && requestNow() - decision.decided_at.getTime() < 15_000;
  const scoreOf = (card: Card, criterion: string) => card.scores.find((s) => s.criterion_id === criterion)?.score ?? null;

  return (
    <div data-request className="space-y-6">
      <div>
        <Link href="/admin" transitionTypes={["nav-back"]} className="mb-2 inline-block text-sm text-ink-3 no-underline hover:text-ink">‹ All requests</Link>
        {/* The name arrives like a broadcast lower third (globals.css). */}
        <div className="lower-third">
          <h1 className="lt-name text-[1.75rem] leading-tight sm:text-[2.1rem]">{name}</h1>
          <p className="lt-meta mt-1.5 flex flex-wrap items-center gap-3 text-ink-2">
            <span className="tabular-nums tracking-wide">{formatReference(r.reference)}</span>
            <span aria-hidden="true" className="text-ink-3">·</span>
            <span>{r.department}</span>
            <Badge tone={r.handled_at ? "neutral" : "sky"}>{r.handled_at ? "Handled" : "New"}</Badge>
          </p>
        </div>
      </div>

      <Panel title="Interview">
        <div className="space-y-4">
          {sent === "booking" && <Alert tone="success">Booking link emailed to {r.email}.</Alert>}
          {booking.slot_id && booking.starts_at && booking.ends_at ? (
            <>
              <p className="text-lg font-semibold">{formatSlot(booking.starts_at, booking.ends_at, tz)} <span className="font-normal text-ink-3">({zoneName(tz)})</span></p>
              {joinOver && <p className="text-ink-2">The interview&apos;s time is over: joining closed 10 minutes after it ended.</p>}
              <div className="flex flex-wrap items-center gap-3">
                {booking.call_id && !joinOver && <LinkButton href={`/admin/calls/${booking.call_id}`}>Join call</LinkButton>}
                <ConfirmSubmit action={cancelBookingAsTeamAction} fields={{ slot: booking.slot_id, back: `/admin/requests/${r.id}` }}
                  label="Cancel booking" confirm="Yes, cancel it and ask them to pick a new time" />
              </div>
            </>
          ) : (
            <>
              <p className="text-ink-2">
                Not booked yet. {booking.has_booking_link ? "They got a link to pick a time when they applied." : "This request is from before booking, so they haven't had a booking link."}
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <form action={sendBookingLinkAction}>
                  <input type="hidden" name="request" value={r.id} />
                  <SubmitButton variant={booking.has_booking_link ? "secondary" : "primary"} pendingLabel="Sending…">
                    {booking.has_booking_link ? "Send the booking link again" : "Send booking link"}
                  </SubmitButton>
                </form>
                {booking.call_id ? (
                  <LinkButton href={`/admin/calls/${booking.call_id}`} variant="secondary">Join call</LinkButton>
                ) : (
                  <form action={startCallAction}>
                    <input type="hidden" name="request" value={r.id} />
                    <SubmitButton variant="secondary" pendingLabel="Opening the call…">Start interview call</SubmitButton>
                  </form>
                )}
              </div>
            </>
          )}
          {/* While the call is open, its links to send, without opening the call. */}
          {booking.call_id && !joinOver && (
            <section aria-labelledby="call-links-title" className="border-t border-line pt-4">
              <h3 id="call-links-title" className="text-[1rem]">Call links</h3>
              <div className="mt-3">
                <CallLinks inviteUrl={inviteUrl(booking.call_id)} applicantEmail={r.email} emailInvite={emailInviteAction.bind(null, booking.call_id)}
                  teamLinkUrl={teamLinkVersion > 0 ? teamInviteUrl(booking.call_id, teamLinkVersion) : null}
                  newTeamLink={newTeamLinkAction.bind(null, booking.call_id)} />
              </div>
            </section>
          )}
        </div>
      </Panel>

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

      <Panel title="Interview questions" description={`The ${r.department} interview kit.`}>
        {kit.length === 0 ? (
          <p className="text-ink-3">This department has no interview questions yet.</p>
        ) : (
          <details>
            <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-leaf-dark">
              Show the {kit.length} question{kit.length === 1 ? "" : "s"}
            </summary>
            <ol className="mt-3 space-y-4">
              {kit.map((q) => (
                <li key={q.position} className="flex gap-3">
                  <span aria-hidden="true" className="w-5 shrink-0 font-serif text-[1.15rem] font-extrabold text-leaf">{q.position}</span>
                  <div>
                    <p className="font-semibold">{q.prompt} <span className="font-normal text-ink-3">(about {q.minutes} minutes)</span></p>
                    {q.guidance && <p className="mt-1 text-ink-2">{q.guidance}</p>}
                  </div>
                </li>
              ))}
            </ol>
          </details>
        )}
      </Panel>

      {notes.length > 0 && (
        <Panel title="Interview notes" description="Typed in the interview call, by each team member. Only the team sees them.">
          <ul className="space-y-4" data-call-notes>
            {notes.map((n) => (
              <li key={n.author}>
                <p className="text-sm font-semibold text-ink-2">{n.author} <span className="font-normal text-ink-3">· {formatDateTime(n.updated_at, tz)}</span></p>
                <p className="mt-1 whitespace-pre-line">{n.body}</p>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <Panel title="Scorecards" description={criteria.length ? `${submitted.length} of ${decision.needed} submitted, on the ${rubric[0]!.rubric_name}.` : undefined}>
        {criteria.length === 0 ? (
          <p className="text-ink-3">This department has no rubric yet, so there&apos;s nothing to score against.</p>
        ) : cards.length === 0 ? (
          <p className="text-ink-2">No scorecards yet. Each interviewer fills in their own, below.</p>
        ) : (
          <div className="space-y-6">
            {submitted.length > 0 && (
              <Table caption="Submitted scorecards">
                <thead>
                  <tr>
                    <th className={th}>Criterion</th>
                    {submitted.map((c) => <th key={c.id} className={th}>{c.scorer_name}</th>)}
                    <th className={th}>Average</th>
                  </tr>
                </thead>
                <tbody>
                  {criteria.map((cr) => (
                    <tr key={cr.id}>
                      <th scope="row" className={`${td} text-left font-semibold`}>{cr.name}</th>
                      {submitted.map((c) => <td key={c.id} className={td}>{scoreOf(c, cr.id) ?? "–"}</td>)}
                      <td className={`${td} font-bold text-leaf-dark`}>{average(submitted.map((c) => scoreOf(c, cr.id)))}</td>
                    </tr>
                  ))}
                  <tr>
                    <th scope="row" className={`${td} text-left font-semibold`}>Recommendation</th>
                    {submitted.map((c) => <td key={c.id} className={td}>{c.recommendation ? RECOMMENDATION[c.recommendation] : "–"}</td>)}
                    <td className={td} />
                  </tr>
                </tbody>
              </Table>
            )}
            <ul className="space-y-4">
              {cards.map((c) => (
                <li key={c.id} className="rounded-[var(--radius-control)] border border-line bg-paper/60 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p>
                      <span className="font-bold">{c.scorer_name}</span>{" "}
                      <span className="text-ink-3">
                        {c.status === "submitted" ? `submitted ${formatDateTime(c.submitted_at!)}` : `is still scoring (draft saved ${formatDateTime(c.updated_at)})`}
                      </span>
                    </p>
                    {!decided && (
                      <div className="flex flex-wrap items-center gap-2">
                        <LinkButton href={`/admin/requests/${r.id}?edit=${c.id}#your-scorecard`} variant="quiet">Edit</LinkButton>
                        <ConfirmSubmit action={deleteScorecardAction} fields={{ scorecard: c.id, request: r.id }}
                          label="Remove" confirm={`Yes, remove ${c.scorer_name}'s scorecard`} />
                      </div>
                    )}
                  </div>
                  {c.summary && <p className="mt-2 whitespace-pre-wrap text-ink-2">{c.summary}</p>}
                  {c.scores.some((s) => s.note) && (
                    <ul className="mt-2 space-y-1 text-[0.95rem] text-ink-2">
                      {c.scores.filter((s) => s.note).map((s) => (
                        <li key={s.criterion_id}><span className="font-semibold">{criteria.find((cr) => cr.id === s.criterion_id)?.name}:</span> {s.note}</li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </Panel>

      {criteria.length > 0 && !decided && (
        <Panel title="Your scorecard" id="your-scorecard"
          description={editing ? `Editing ${editing.scorer_name}'s scorecard.` : "Each interviewer scores on their own, then submits."}>
          {editing && <p className="mb-4"><Link href={`/admin/requests/${r.id}#your-scorecard`}>Start a new scorecard instead</Link></p>}
          <ScorecardForm key={editing?.id ?? "new"} requestId={r.id} criteria={criteria} initial={initial} />
        </Panel>
      )}

      <Panel title="Decision">
        {decision.outcome ? (
          <div className="space-y-3">
            <p className="flex flex-wrap items-center gap-3">
              {justDecided && <><Bloom className="decision-bloom h-10 w-9" /><Petals /></>}
              <Badge tone={OUTCOME_TONE[decision.outcome]}>{OUTCOME_LABEL[decision.outcome]}</Badge>
              <span className="text-ink-3">Sent {formatDateTime(decision.decided_at!)}</span>
            </p>
            <p className="text-ink-2">Decision sent to {r.email}{r.guardian_email ? `, with a copy to ${r.guardian_email}` : ""}.</p>
            {decision.note && <p className="whitespace-pre-wrap text-ink-2"><span className="font-semibold text-ink">Note:</span> {decision.note}</p>}
          </div>
        ) : criteria.length === 0 ? (
          <p className="text-ink-3">Decisions follow the scorecards, and this department has no rubric yet. Reply to the applicant from Gmail for now.</p>
        ) : submitted.length < decision.needed ? (
          <p className="text-ink-2">The decision opens once {decision.needed} interviewers have submitted scorecards ({submitted.length} so far).</p>
        ) : (
          <DecisionForm requestId={r.id} firstName={r.first_name} department={r.department} email={r.email} guardianEmail={r.guardian_email} />
        )}
      </Panel>

      <div className="flex flex-wrap items-center gap-4">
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
