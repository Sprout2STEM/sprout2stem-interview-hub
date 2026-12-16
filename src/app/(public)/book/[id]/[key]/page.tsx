import type { Metadata } from "next";
import { BookingPicker, type BookedView, type FreeSlot } from "./booking-picker";
import { MyProgress } from "@/components/my-progress";
import { Alert } from "@/components/ui";
import { bookingHash } from "@/lib/booking/keys";
import { googleCalendarUrl } from "@/lib/booking/time";
import { inviteUrl } from "@/lib/call/keys";
import { withApplicant } from "@/lib/db/context";
import { formatReference } from "@/lib/open-requests/reference";
import { requestNow } from "@/lib/time";
import { Ink } from "@/components/ink";
import { ReferenceTiles } from "@/components/reference-tiles";

export const metadata: Metadata = { title: "Pick your interview time", referrer: "no-referrer" };
export const dynamic = "force-dynamic";

interface Info { first_name: string; reference: string; slot_id: string | null; starts_at: Date | null; ends_at: Date | null; call_id: string | null; timezone: string }


/** The applicant's own booking page (/book/<requestId>/<key>); the database checks the key. */
export default async function BookingPage({ params, searchParams }: { params: Promise<{ id: string; key: string }>; searchParams: Promise<{ new?: string }> }) {
  const { id, key } = await params;
  const isNew = (await searchParams).new === "1";
  const valid = /^[0-9a-f-]{36}$/.test(id) && /^[\w-]{20,100}$/.test(key);
  const data = valid
    ? await withApplicant(null, async (tx) => {
        const [info] = await tx<Info[]>`select * from hub.booking_info(${id}, ${bookingHash(key)})`;
        const free = await tx<{ id: string; starts_at: Date; ends_at: Date }[]>`select * from hub.booking_free_slots(${id}, ${bookingHash(key)})`;
        const [heard] = await tx<{ heard: boolean }[]>`select hub.booking_heard_back(${id}, ${bookingHash(key)}) as heard`;
        return { info: info!, free, heardBack: !!heard?.heard };
      }).catch(() => null)
    : null;

  if (!data) {
    return (
      <div className="card mx-3 my-6 rounded-[var(--radius-panel)] px-5 py-8 sm:mx-auto sm:my-10 sm:px-10 sm:py-10 max-w-xl">
        <h1 className="text-[1.875rem] leading-tight sm:text-[2.25rem]"><Ink>This booking link doesn&apos;t work.</Ink></h1>
        <p className="mt-4 text-ink-2">Use the whole link from the email we sent you, or ask the Sprout2STEM team for a new one.</p>
      </div>
    );
  }

  const { info, free, heardBack } = data;
  const now = requestNow();
  let booked: BookedView | null = null;
  if (info.slot_id && info.starts_at && info.ends_at) {
    const callUrl = info.call_id ? inviteUrl(info.call_id) : null;
    booked = {
      start: info.starts_at.toISOString(),
      end: info.ends_at.toISOString(),
      callUrl,
      calendarUrl: googleCalendarUrl({ title: "Sprout2STEM interview", start: info.starts_at, end: info.ends_at, details: callUrl ? `Join your interview: ${callUrl}` : "Sprout2STEM interview" }),
      canChange: info.starts_at.getTime() > now, // until it starts
      past: info.ends_at.getTime() < now,
    };
  }
  // Where they are: picking a time, waiting for the interview, or waiting to hear back.
  const current: 1 | 2 | 3 = heardBack || booked?.past ? 3 : booked ? 2 : 1;
  const slots: FreeSlot[] = free.map((s) => ({ id: s.id, start: s.starts_at.toISOString(), end: s.ends_at.toISOString() }));

  return (
    <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6 sm:py-12">
      {isNew && (
        <div className="mb-6">
          <Alert tone="success" title="Request sent">
            Your reference is <ReferenceTiles value={formatReference(info.reference)} />. We&apos;ve emailed you a link to this page, so you can come back to it.
          </Alert>
        </div>
      )}
      <div className="mb-8">
        <MyProgress current={current} heardBack={heardBack} />
      </div>
      <BookingPicker requestId={id} bookingKey={key} firstName={info.first_name} timezone={info.timezone} booked={booked} slots={slots} />
    </div>
  );
}
