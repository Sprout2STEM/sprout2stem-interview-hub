import "server-only";
import { currentNotice } from "@/lib/applicant/privacy";
import { withApplicant } from "@/lib/db/context";
import { getPublicData, openCycle } from "@/lib/public";
import type { OpenForm, Question } from "./types";

/** The open round's form: its departments and published questions. Null when no round is open. */
export async function loadOpenForm(): Promise<OpenForm | null> {
  const { cycles, tracks } = await getPublicData();
  const cycle = openCycle(cycles);
  if (!cycle) return null;
  return withApplicant(null, async (tx) => {
    const [fv] = await tx<{ id: string }[]>`select id from hub.form_versions where cycle_id = ${cycle.id} and status = 'published'`;
    if (!fv) return null;
    const questions = await tx<Question[]>`
      select id, track_id, position, kind, label, help_text, required, options, max_length
      from hub.form_questions where form_version_id = ${fv.id} order by position`;
    const notice = await currentNotice(tx, "applicant");
    const open = tracks.filter((t) => t.cycle_id === cycle.id);
    const byTrack: Record<string, Question[]> = {};
    for (const t of open) byTrack[t.id] = questions.filter((q) => q.track_id === t.id);
    return {
      cycle: { id: cycle.id, name: cycle.name },
      formVersionId: fv.id,
      noticeVersion: notice.version,
      tracks: open.map((t) => ({ id: t.id, name: t.department_name, description: t.department_description })),
      shared: questions.filter((q) => q.track_id === null),
      byTrack,
    };
  });
}
