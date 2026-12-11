import "server-only";
import { adminEmail } from "@/lib/admin/auth";
import { config } from "@/lib/config";
import { defaultChapterId, withJobs, type Tx } from "@/lib/db/context";
import { notificationEmails } from "@/lib/email/notify-team";
import { enqueueEmail } from "@/lib/email/queue";
import type { Rendered } from "@/lib/email/templates";

/** The Sprout2STEM Gmail plus the team notification addresses. (The public role can't read settings; the job runner's can.) */
export async function teamAddresses(): Promise<string[]> {
  const listed = await withJobs(await defaultChapterId(), (tx) => notificationEmails(tx));
  return [...new Set([adminEmail(), ...listed].filter((a): a is string => !!a).map((a) => a.trim().toLowerCase()))];
}

/** Queues one email per address; the key makes a repeat (double click, retry) send nothing new. */
export async function queueEmails(tx: Tx, to: string[], template: string, rendered: Rendered, key: string): Promise<void> {
  for (const address of to) {
    await enqueueEmail(tx, { to: address, userId: null, template, rendered, priority: 1, key: `${key}:${address}` });
  }
}

export const adminRequestUrl = (requestId: string) => new URL(`/admin/requests/${requestId}`, config().APP_BASE_URL).toString();
