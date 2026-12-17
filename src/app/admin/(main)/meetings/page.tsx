import type { Metadata } from "next";
import { MeetingCard, type MeetingView } from "./meeting-card";
import { NewMeetingForm } from "./new-meeting-form";
import { EmptyState, Panel } from "@/components/ui";
import { requireAdmin } from "@/lib/admin/auth";
import { formatSlotDay, formatSlotTime, googleCalendarUrl, zoneName } from "@/lib/booking/time";
import { config } from "@/lib/config";
import { withApplicant } from "@/lib/db/context";
import { meetingUrl } from "@/lib/meetings/links";

export const metadata: Metadata = { title: "Meetings" };

interface Row { id: string; slug: string; title: string; agenda: string | null; starts_at: Date | null; status: string; in_call: number; waiting: number }

/**
 * Sprout2STEM's own meeting links: for team meetings, department check-ins, anything that isn't an
 * interview. Each meeting gets a named link; anyone with it asks to join and an admin lets them in.
 */
export default async function MeetingsPage() {
  const session = await requireAdmin();
  const [rows, tz] = await withApplicant(null, async (tx) => {
    const rows = await tx<Row[]>`select id, slug, title, agenda, starts_at, status, in_call, waiting from hub.admin_meetings(${session})`;
    const [c] = await tx<{ timezone: string }[]>`select timezone from hub.chapters where id = hub.chapter()`;
    return [rows, c!.timezone] as const;
  });
  const origin = new URL(config().APP_BASE_URL).origin;
  const meetings: MeetingView[] = rows.map((r) => {
    const url = meetingUrl(r.slug);
    return {
      id: r.id, title: r.title, url, agenda: r.agenda, open: r.status === "open", inCall: r.in_call, waiting: r.waiting,
      when: r.starts_at ? `${formatSlotDay(r.starts_at, tz)} at ${formatSlotTime(r.starts_at, tz)}` : null,
      ics: `/m/${r.slug}/calendar.ics`, qr: `/m/${r.slug}/qr.svg`,
      google: r.starts_at ? googleCalendarUrl({ title: r.title, start: r.starts_at, end: new Date(r.starts_at.getTime() + 3_600_000), details: [r.agenda, `Join: ${url}`].filter(Boolean).join("\n\n") }) : null,
    };
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[1.75rem] leading-tight sm:text-[2rem]">Meetings</h1>
        <p className="mt-1.5 max-w-[65ch] text-ink-2">
          Sprout2STEM&apos;s own meeting links, for team meetings, check-ins and anything that isn&apos;t an interview. Anyone with a link types
          their name and asks to join; someone signed in here lets them in. Up to 4 people at once, private and free.
        </p>
      </div>
      <Panel title="New meeting">
        <NewMeetingForm zone={zoneName(tz)} origin={origin} />
      </Panel>
      {meetings.length === 0 ? (
        <EmptyState title="No meetings yet.">Make one above and share its link.</EmptyState>
      ) : (
        <ul className="space-y-4" aria-label="Meetings">
          {meetings.map((m) => <li key={m.id}><MeetingCard m={m} /></li>)}
        </ul>
      )}
    </div>
  );
}
