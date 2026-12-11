"use server";

import { redirect } from "next/navigation";
import { adminEmail } from "@/lib/admin/auth";
import { currentNotice } from "@/lib/applicant/privacy";
import { allow } from "@/lib/auth/rate-limit";
import { config } from "@/lib/config";
import { defaultChapterId, withApplicant, withJobs } from "@/lib/db/context";
import { notificationEmails, sendQueuedSoon } from "@/lib/email/notify-team";
import { enqueueEmail } from "@/lib/email/queue";
import { bookingLink, openRequestToTeam } from "@/lib/email/templates";
import { bookingHash, bookingKey, bookingUrl } from "@/lib/booking/keys";
import { loadOpenForm } from "@/lib/open-requests/form";
import { formatReference } from "@/lib/open-requests/reference";
import { rawFromFormData, validateOpenRequest } from "@/lib/open-requests/validate";
import { clientKey } from "@/lib/request";

export interface OpenRequestState {
  error: string | null;
  fieldErrors?: Record<string, string>;
}

const REQUESTS_PER_HOUR = 5;

/** Turns a database refusal ("validation: …", "closed: …") into a sentence for the form. */
function refusal(e: unknown): string {
  const m = (e as Error).message ?? "";
  const reason = m.match(/^(?:validation|closed): (.+)$/)?.[1];
  return reason ? reason.charAt(0).toUpperCase() + reason.slice(1) + "." : "Something went wrong. Please try again in a moment.";
}

export async function submitOpenRequest(_prev: OpenRequestState, fd: FormData): Promise<OpenRequestState> {
  if (fd.get("age") === "under_13") redirect("/apply/not-eligible");
  // The hidden "website" field is a spam trap: people never see it, bots fill it in.
  if (String(fd.get("website") ?? "").trim() !== "") redirect("/apply/thanks");

  const form = await loadOpenForm();
  if (!form) return { error: "Interview requests aren't open right now." };
  // The page's questions must be the ones being checked, or new questions would be "missing" with nothing to fill in.
  if (fd.get("form_version") !== form.formVersionId) {
    return { error: "The questions changed after you opened this page. Copy your longer answers, reload the page, and send it again." };
  }
  const checked = validateOpenRequest(form, rawFromFormData(fd, form));
  if (!checked.ok) return { error: checked.error, fieldErrors: checked.fieldErrors };
  if (!(await allow(`open_request:client:${await clientKey()}`, REQUESTS_PER_HOUR, 3600))) {
    return { error: "Too many requests from this device. Wait an hour and try again." };
  }

  const v = checked.value;
  const key = String(fd.get("submission") ?? "");
  const chapterId = await defaultChapterId();
  // The public role can't read team settings; the job runner's role can (and already sends these emails).
  const teamAddresses = await withJobs(chapterId, (tx) => notificationEmails(tx));
  let booking: string;
  try {
    booking = await withApplicant(null, async (tx) => {
      const notice = v.ageGroup === "13_17" ? (await currentNotice(tx, "teen")).version : form.noticeVersion;
      const [row] = await tx<{ id: string; reference: string }[]>`
        select * from hub.submit_open_request(${v.trackId}, ${v.firstName}, ${v.lastName}, ${v.email}, ${v.grade}, ${v.school},
          ${v.ageGroup}, ${v.guardianEmail}, ${v.times}, ${tx.json(v.answers as never)}, ${notice},
          ${/^[\w-]{16,64}$/.test(key) ? key : null})`;
      const ref = formatReference(row!.reference);
      const rendered = openRequestToTeam({
        reference: ref, name: `${v.firstName} ${v.lastName}`, email: v.email, grade: v.grade, school: v.school, ageGroup: v.ageGroup,
        guardian: v.guardianEmail, department: form.tracks.find((t) => t.id === v.trackId)!.name, times: v.times,
        answers: v.answerList, adminUrl: new URL("/admin", config().APP_BASE_URL).toString(),
      });
      const team = new Set([adminEmail(), ...teamAddresses].filter((a): a is string => !!a).map((a) => a.trim().toLowerCase()));
      // Keyed by request and address, so a resent form never emails the team twice.
      for (const to of team) {
        await enqueueEmail(tx, { to, userId: null, template: "open_request.team", rendered, priority: 1, key: `open_request:${row!.id}:${to}` });
      }
      // Their own booking page, to pick an interview time now or later (the link is emailed too).
      await tx`select hub.set_booking_hash(${row!.id}, ${bookingHash(bookingKey(row!.id))})`;
      await enqueueEmail(tx, {
        to: v.email, userId: null, template: "booking.link", priority: 1, key: `booking_link:${row!.id}`,
        rendered: bookingLink({ firstName: v.firstName, reference: ref, url: bookingUrl(row!.id) }),
      });
      return `/book/${row!.id}/${bookingKey(row!.id)}?new=1`;
    });
  } catch (e) {
    return { error: refusal(e) };
  }
  sendQueuedSoon(chapterId);
  redirect(booking);
}
