import { requestNow } from "@/lib/time";
import type { Metadata } from "next";
import { OfferResponse } from "./offer-response";
import { EmptyState } from "@/components/ui";
import { getPortalState } from "@/lib/applicant/portal";
import { requireApplicant } from "@/lib/auth/viewer";
import { formatDateTime } from "@/lib/format";
import { getPublicData } from "@/lib/public";

export const metadata: Metadata = { title: "Your decision" };
export const dynamic = "force-dynamic";

export default async function DecisionPage() {
  const viewer = await requireApplicant();
  const [state, pub] = await Promise.all([getPortalState(viewer.userId), getPublicData()]);
  const d = state.decision;
  const tz = pub.chapter.timezone;
  if (!d) {
    return (
      <div>
        <h1 className="mb-6 text-[2rem]">Your decision</h1>
        <EmptyState title="Decisions aren't out yet">Everyone hears at the same time. We&apos;ll email you when your decision is ready.</EmptyState>
      </div>
    );
  }
  const expired = d.respond_by ? new Date(d.respond_by).getTime() < requestNow() : false;
  return (
    <div className="space-y-6">
      <h1 className="text-[2rem]">Your decision</h1>
      {d.outcome === "accept" && (
        <section className="rounded-[var(--radius-panel)] border border-leaf/40 bg-surface p-6">
          <p className="text-2xl font-bold">
            {d.offer_response === "accepted"
              ? `Welcome to Sprout2STEM${d.track_name ? `’s ${d.track_name} team` : ""}!`
              : `You’re invited to join Sprout2STEM${d.track_name ? `’s ${d.track_name} team` : ""}.`}
          </p>
          {d.offer_response !== "accepted" && <p className="mt-3 text-ink-2">We were impressed by your application and interview, and we&apos;d love for you to join the team.</p>}
          {d.offer_id && d.offer_response === "pending" && !expired && (
            <div className="mt-6">
              <p className="font-semibold">Please let us know by {formatDateTime(d.respond_by, tz)}.</p>
              <div className="mt-3"><OfferResponse offerId={d.offer_id} /></div>
            </div>
          )}
          {d.offer_response === "accepted" && <p className="mt-4 font-semibold text-leaf-dark">You accepted. We&apos;ll be in touch about next steps.</p>}
          {d.offer_response === "declined" && <p className="mt-4 text-ink-2">You declined this offer. Thank you for letting us know.</p>}
          {d.offer_response === "pending" && expired && <p className="mt-4 text-ink-2">The response date has passed. Contact the recruitment team if you still want to join.</p>}
        </section>
      )}
      {d.outcome === "waitlist" && (
        <section className="rounded-[var(--radius-panel)] border border-pollen bg-surface p-6">
          <p className="text-2xl font-bold">You&apos;re on our waitlist.</p>
          <p className="mt-3 text-ink-2">We had more strong applicants than places this round. If a place opens, we&apos;ll email you. You don&apos;t need to do anything now.</p>
        </section>
      )}
      {d.outcome === "decline" && (
        <section className="rounded-[var(--radius-panel)] border border-line bg-surface p-6">
          <p className="text-2xl font-bold">Thank you for applying.</p>
          <p className="mt-3 text-ink-2">We aren&apos;t able to offer you a place this round. This was a difficult decision, and we hope you&apos;ll apply again in a future round.</p>
        </section>
      )}
      <p className="text-sm text-ink-3">Released {formatDateTime(d.released_at, tz)}.</p>
    </div>
  );
}
