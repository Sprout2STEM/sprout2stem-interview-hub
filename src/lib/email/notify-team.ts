import "server-only";
import { after } from "next/server";
import type { Tx } from "@/lib/db/context";
import { processEmailQueue } from "@/lib/email/queue";

/** The team addresses that receive interview requests (Organization → Privacy and launch → Notifications). */
export async function notificationEmails(tx: Tx): Promise<string[]> {
  const [row] = await tx<{ value: unknown }[]>`select value from hub.platform_settings where chapter_id = hub.chapter() and key = 'notification_emails'`;
  return Array.isArray(row?.value) ? (row.value as unknown[]).filter((v): v is string => typeof v === "string") : [];
}

/** Sends what was just queued as soon as the response has gone out, instead of waiting for a job run. */
export function sendQueuedSoon(chapterId: string): void {
  after(async () => {
    try {
      await processEmailQueue(chapterId, 10);
    } catch (e) {
      console.error("email queue:", (e as Error).message);
    }
  });
}
