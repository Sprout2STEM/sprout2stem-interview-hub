import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { deleteRequestAction, setHandledAction } from "../../actions";
import { DeleteRequestButton } from "../../forms";
import { startCallAction } from "@/app/admin/calls/actions";
import { cancelBookingAsTeamAction, sendBookingLinkAction } from "../../times/actions";
import { ConfirmSubmit } from "../../times/confirm-submit";
import { formatSlot, zoneName } from "@/lib/booking/time";
import { SubmitButton } from "@/components/submit-button";
import { Alert, Badge, KeyValue, LinkButton, Panel } from "@/components/ui";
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

interface Booking { slot_id: string | null; starts_at: Date | null; ends_at: Date | null; call_id: string | null; call_status: string | null; has_booking_link: boolean }

export default async function RequestPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ sent?: string }> }) {
  const hash = await requireAdmin();
  const { id } = await params;
  const { sent } = await searchParams;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const [r, booking, tz] = await withApplicant(null, async (tx) => {
    const [r] = await tx<Detail[]>`select * from hub.admin_get_request(${hash}, ${id})`;
    const [b] = await tx<Booking[]>`select * from hub.admin_request_booking(${hash}, ${id})`;
    const [c] = await tx<{ timezone: string }[]>`select timezone from hub.chapters where id = hub.chapter()`;
    return [r, b, c!.timezone] as const;
  });
  if (!r || !booking) notFound();
  const name = `${r.first_name} ${r.last_name}`;

  return (
    <div className="space-y-6">
      <div>
        <Link href="/admin" className="mb-2 inline-block text-sm text-ink-3 no-underline hover:text-ink">‹ All requests</Link>
        <h1 className="text-[1.75rem] leading-tight sm:text-[2rem]">{name}</h1>
        <p className="mt-1.5 flex flex-wrap items-center gap-3 text-ink-2">
          <span className="tabular-nums tracking-wide">{formatReference(r.reference)}</span>
          <Badge tone={r.handled_at ? "neutral" : "sky"}>{r.handled_at ? "Handled" : "New"}</Badge>
        </p>
      </div>

      <Panel title="Interview">
        <div className="space-y-4">
          {sent === "booking" && <Alert tone="success">Booking link emailed to {r.email}.</Alert>}
          {booking.slot_id && booking.starts_at && booking.ends_at ? (
            <>
              <p className="text-lg font-semibold">{formatSlot(booking.starts_at, booking.ends_at, tz)} <span className="font-normal text-ink-3">({zoneName(tz)})</span></p>
              <div className="flex flex-wrap items-center gap-3">
                {booking.call_id && <LinkButton href={`/admin/calls/${booking.call_id}`}>Join call</LinkButton>}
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
