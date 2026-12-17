import { withApplicant } from "@/lib/db/context";
import { meetingIcs } from "@/lib/meetings/ics";
import { meetingUrl } from "@/lib/meetings/links";
import { isMeetingSlug } from "@/lib/meetings/slug";

/** "Add to calendar": the meeting as a calendar file (anyone with the link may have it, like the link itself). */
export async function GET(_req: Request, ctx: { params: Promise<{ slug: string }> }) {
  const { slug } = await ctx.params;
  if (!isMeetingSlug(slug)) return new Response("Not found", { status: 404 });
  const [m] = await withApplicant(null, (tx) =>
    tx<{ id: string; title: string; agenda: string | null; starts_at: Date | null; status: string }[]>`select * from hub.meeting_info(${slug})`);
  if (!m || m.status !== "open") return new Response("Not found", { status: 404 });
  const body = meetingIcs({ uid: m.id, title: m.title, url: meetingUrl(slug), agenda: m.agenda, startsAt: m.starts_at, now: new Date() });
  return new Response(body, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="${slug}.ics"`,
      "Cache-Control": "no-store",
    },
  });
}
