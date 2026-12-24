import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { MeetingJoin } from "./meeting-join";
import { CallMessage } from "@/components/call/meet-call";
import { formatSlotDay, formatSlotTime, zoneName } from "@/lib/booking/time";
import { withApplicant } from "@/lib/db/context";
import { isMeetingSlug } from "@/lib/meetings/slug";

export const metadata: Metadata = { title: "Join a Sprout2STEM meeting", referrer: "no-referrer", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/**
 * A Sprout2STEM meeting link (/m/<slug>), made under Meetings in /admin. Anyone with it sees the
 * meeting's name, time and agenda, types their name and asks to join; someone from the team lets them in.
 */
export default async function MeetingPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!isMeetingSlug(slug)) notFound();
  const [m, tz] = await withApplicant(null, async (tx) => {
    const [m] = await tx<{ id: string; title: string; agenda: string | null; starts_at: Date | null; status: string }[]>`select * from hub.meeting_info(${slug})`;
    const [c] = await tx<{ timezone: string }[]>`select timezone from hub.chapters where id = hub.chapter()`;
    return [m, c!.timezone] as const;
  });
  if (!m) notFound();
  if (m.status !== "open") {
    return (
      <CallMessage title="This meeting has ended.">
        <p className="max-w-md text-ink-2">If you were expecting it, ask the person who sent the link for a new one.</p>
      </CallMessage>
    );
  }
  const when = m.starts_at ? `${formatSlotDay(m.starts_at, tz)} at ${formatSlotTime(m.starts_at, tz)} (${zoneName(tz)})` : null;
  return <MeetingJoin slug={slug} title={m.title} when={when} agenda={m.agenda} />;
}
