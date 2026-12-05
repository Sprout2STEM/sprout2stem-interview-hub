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

export async function currentNotice(tx: Tx, audience: Notice["audience"]): Promise<Notice> {
  const [n] = await tx<Notice[]>`
    select version, audience, title, body_md, status from hub.privacy_notices
    where chapter_id = hub.chapter() and audience = ${audience}
    order by (status = 'approved') desc, created_at desc limit 1`;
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
