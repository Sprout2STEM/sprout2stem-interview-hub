import type { Metadata } from "next";
import Link from "next/link";
import { cancelBookingAsTeamAction, removeTimeAction } from "./actions";
import { AddTimesForm } from "./add-times-form";
import { ConfirmSubmit } from "./confirm-submit";
import { SubmitButton } from "@/components/submit-button";
import { Badge, EmptyState, Panel } from "@/components/ui";
import { requireAdmin } from "@/lib/admin/auth";
import { dayKey, formatSlotDay, formatSlotTime, zoneName } from "@/lib/booking/time";
import { withApplicant } from "@/lib/db/context";
import { requestNow } from "@/lib/time";

export const metadata: Metadata = { title: "Interview times" };

interface Slot { id: string; starts_at: Date; ends_at: Date; request_id: string | null; applicant_name: string | null }

export default async function InterviewTimesPage() {
  const session = await requireAdmin();
  const [slots, tz] = await withApplicant(null, async (tx) => {
    const slots = await tx<Slot[]>`select * from hub.admin_list_slots(${session})`;
    const [c] = await tx<{ timezone: string }[]>`select timezone from hub.chapters where id = hub.chapter()`;
    return [slots, c!.timezone] as const;
  });
  const days = new Map<string, Slot[]>();
  for (const s of slots) days.set(dayKey(s.starts_at, tz), [...(days.get(dayKey(s.starts_at, tz)) ?? []), s]);
  const tomorrow = dayKey(new Date(requestNow() + 24 * 60 * 60 * 1000), tz);
  const booked = slots.filter((s) => s.request_id).length;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="display-title text-[2rem] leading-[1.1] sm:text-[2.5rem]">Interview times</h1>
        <p className="mt-1.5 text-ink-2">
          Applicants pick one of these right after they apply. {slots.length > 0 && `${slots.length - booked} free, ${booked} booked.`}
        </p>
      </div>

      <Panel title="Add times">
        <AddTimesForm defaultDate={tomorrow} zone={zoneName(tz)} />
      </Panel>

      {days.size === 0 ? (
        <EmptyState title="No upcoming interview times.">Add some above, and applicants can start booking.</EmptyState>
      ) : (
        [...days.values()].map((daySlots) => (
          <section key={dayKey(daySlots[0]!.starts_at, tz)} aria-label={formatSlotDay(daySlots[0]!.starts_at, tz)}>
            <h2 className="text-lg">{formatSlotDay(daySlots[0]!.starts_at, tz)}</h2>
            <ul className="glass rise mt-2 divide-y divide-white/[0.06] rounded-[var(--radius-panel)]">
              {daySlots.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
                  <span className="font-medium tabular-nums">{formatSlotTime(s.starts_at, tz)}–{formatSlotTime(s.ends_at, tz)}</span>
                  {s.request_id ? (
                    <span className="flex flex-wrap items-center gap-3">
                      <Badge tone="leaf">Booked</Badge>
                      <Link href={`/admin/requests/${s.request_id}`}>{s.applicant_name}</Link>
                      <ConfirmSubmit action={cancelBookingAsTeamAction} fields={{ slot: s.id, back: "/admin/times" }} label="Cancel booking" confirm="Yes, cancel it" />
                    </span>
                  ) : (
                    <span className="flex items-center gap-3">
                      <Badge>Free</Badge>
                      <form action={removeTimeAction}>
                        <input type="hidden" name="slot" value={s.id} />
                        <SubmitButton variant="quiet" pendingLabel="Removing…" aria-label={`Remove ${formatSlotTime(s.starts_at, tz)}`}>Remove</SubmitButton>
                      </form>
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}
