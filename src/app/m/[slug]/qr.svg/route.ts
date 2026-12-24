import QRCode from "qrcode";
import { withApplicant } from "@/lib/db/context";
import { meetingUrl } from "@/lib/meetings/links";
import { isMeetingSlug } from "@/lib/meetings/slug";

/** The meeting link as a QR code (SVG), to show on a screen or print for a room. */
export async function GET(_req: Request, ctx: { params: Promise<{ slug: string }> }) {
  const { slug } = await ctx.params;
  if (!isMeetingSlug(slug)) return new Response("Not found", { status: 404 });
  const [m] = await withApplicant(null, (tx) => tx<{ status: string }[]>`select status from hub.meeting_info(${slug})`);
  if (!m || m.status !== "open") return new Response("Not found", { status: 404 });
  const svg = await QRCode.toString(meetingUrl(slug), { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#071012", light: "#ffffff" } });
  return new Response(svg, { headers: { "Content-Type": "image/svg+xml", "Cache-Control": "no-store" } });
}
