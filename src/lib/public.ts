import "server-only";
import { cache } from "react";
import { withApplicant } from "@/lib/db/context";

export interface PublicCycle {
  id: string;
  name: string;
  slug: string;
  description: string;
  status: string;
  opens_at: Date | null;
  closes_at: Date | null;
  interviews_start: Date | null;
  interviews_end: Date | null;
  decision_release_at: Date | null;
  max_department_choices: number;
  choices_ranked: boolean;
  hear_back_note: string;
  min_interviewers: number;
}

export interface PublicTrack {
  id: string;
  cycle_id: string;
  name: string;
  description: string;
  department_name: string;
  department_description: string;
}

/** Public data uses the applicant role with no identity: only published, public rows are visible. */
export const getPublicData = cache(async () => {
  return withApplicant(null, async (tx) => {
    const [chapter] = await tx<{ id: string; name: string; timezone: string }[]>`
      select id, name, timezone from hub.chapters where id = hub.chapter()`;
    const cycles = await tx<PublicCycle[]>`
      select id, name, slug, description, status, opens_at, closes_at, interviews_start, interviews_end,
             decision_release_at, max_department_choices, choices_ranked, hear_back_note, min_interviewers
      from hub.cycles where chapter_id = hub.chapter() order by opens_at nulls last`;
    const tracks = await tx<PublicTrack[]>`
      select t.id, t.cycle_id, t.name, t.description, d.name as department_name, d.description as department_description
      from hub.tracks t join hub.departments d on d.id = t.department_id
      where t.chapter_id = hub.chapter() order by d.name`;
    const settings = await tx<{ key: string; value: unknown }[]>`
      select key, value from hub.platform_settings where chapter_id = hub.chapter()`;
    const dataMode = (settings.find((s) => s.key === "data_mode")?.value as string | undefined) ?? "synthetic";
    const support = (settings.find((s) => s.key === "support_contact")?.value as string | undefined) ?? null;
    // While this is on, applying needs an application password from the team (Recruitment → Application access).
    const [inv] = await tx<{ required: boolean }[]>`select hub.invites_required(hub.chapter()) as required`;
    return { chapter: chapter!, cycles, tracks, dataMode, support, invitesRequired: !!inv?.required };
  });
});

export function openCycle(cycles: PublicCycle[]): PublicCycle | undefined {
  const now = Date.now();
  return cycles.find(
    (c) => c.status === "open" && (!c.opens_at || c.opens_at.getTime() <= now) && (!c.closes_at || c.closes_at.getTime() > now),
  );
}
