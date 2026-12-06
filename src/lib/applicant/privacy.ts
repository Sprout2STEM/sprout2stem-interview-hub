import "server-only";
import type { Tx } from "@/lib/db/context";
import { PRIVACY_NOTICE_VERSION_FALLBACK } from "@/lib/constants";

export interface Notice {
  version: string;
  audience: "applicant" | "teen" | "guardian";
  title: string;
  body_md: string;
  status: "draft" | "approved";
}

/** Placeholder addresses from the original notice drafts, shown as the organization's contact instead. */
const PLACEHOLDER_CONTACTS = ["recruitment@example.invalid"];

/**
 * Shows the organization's contact address (Privacy and launch → support contact) wherever a notice
 * has `{{contact}}` or a placeholder address. The stored, approved wording is left as it is.
 */
export function withContact(body: string, contact: string | null | undefined): string {
  if (!contact || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(contact) || /\.(invalid|test|example|localhost)$/i.test(contact)) return body;
  let out = body.split("{{contact}}").join(contact);
  for (const placeholder of PLACEHOLDER_CONTACTS) out = out.split(placeholder).join(contact);
  return out;
}

export async function currentNotice(tx: Tx, audience: Notice["audience"]): Promise<Notice> {
  const [n] = await tx<Notice[]>`
    select version, audience, title, body_md, status from hub.privacy_notices
    where chapter_id = hub.chapter() and audience = ${audience}
    order by (status = 'approved') desc, created_at desc limit 1`;
  if (n) {
    const [c] = await tx<{ contact: string | null }[]>`
      select value #>> '{}' as contact from hub.platform_settings where chapter_id = hub.chapter() and key = 'support_contact'`;
    return { ...n, body_md: withContact(n.body_md, c?.contact) };
  }
  return (
    n ?? {
      version: PRIVACY_NOTICE_VERSION_FALLBACK,
      audience,
      title: "Privacy notice",
      body_md: "The privacy notice has not been written yet. Ask the recruitment team for details before applying.",
      status: "draft",
    }
  );
}
