import type { Metadata } from "next";
import Link from "next/link";
import { markNotificationsRead } from "../actions";
import { SubmitButton } from "@/components/submit-button";
import { EmptyState } from "@/components/ui";
import { requireApplicant } from "@/lib/auth/viewer";
import { withApplicant } from "@/lib/db/context";
import { formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Messages" };
export const dynamic = "force-dynamic";

export default async function NotificationsPage() {
  const viewer = await requireApplicant();
  const rows = await withApplicant(viewer.userId, (tx) =>
    tx<{ id: string; title: string; body: string; link: string | null; created_at: Date; read_at: Date | null }[]>`
      select id, title, body, link, created_at, read_at from hub.notifications where user_id = ${viewer.userId} order by created_at desc limit 50`);
  const unread = rows.filter((r) => !r.read_at).length;
  return (
    <div>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-[2rem]">Messages</h1>
        {unread > 0 && <form action={markNotificationsRead}><SubmitButton variant="secondary">Mark all as read</SubmitButton></form>}
      </div>
      <p className="mb-6 text-ink-2">Updates about your application appear here and by email. To ask a question, email the recruitment team — interviewers never message applicants directly.</p>
      {rows.length === 0 ? <EmptyState title="No messages yet">We&apos;ll post updates here as your application moves forward.</EmptyState> : (
        <ul className="divide-y divide-line rounded-[var(--radius-panel)] border border-line bg-surface">
          {rows.map((n) => (
            <li key={n.id} className="px-4 py-3.5">
              <p className={n.read_at ? "" : "font-bold"}>{n.link ? <Link href={n.link}>{n.title}</Link> : n.title}{!n.read_at && <span className="sr-only"> (unread)</span>}</p>
              {n.body && <p className="text-ink-2">{n.body}</p>}
              <p className="text-sm text-ink-3">{formatDateTime(n.created_at)}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
