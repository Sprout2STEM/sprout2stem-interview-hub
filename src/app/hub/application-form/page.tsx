import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth/viewer";
import { withStaff } from "@/lib/db/context";

export const dynamic = "force-dynamic";

/** Shortcut to the form builder of the current recruitment cycle. */
export default async function ApplicationFormShortcut() {
  const viewer = await requireStaff({ roles: ["president", "coordinator", "department_lead"] });
  const [cycle] = await withStaff(viewer.userId, (tx) => tx<{ id: string }[]>`
    select id from hub.cycles where chapter_id = hub.chapter() and status <> 'archived'
    order by (status = 'open') desc, created_at desc limit 1`);
  redirect(cycle ? `/hub/cycles/${cycle.id}#application-form` : "/hub/cycles/new");
}
