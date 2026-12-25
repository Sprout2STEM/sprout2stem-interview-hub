"use server";

import { allow } from "@/lib/auth/rate-limit";
import { inviteHash, personSecretHash, teamInviteHash } from "@/lib/call/keys";
import { randomToken } from "@/lib/crypto";
import { withApplicant } from "@/lib/db/context";
import { clientKey } from "@/lib/request";

/** The applicant's "Ask to join": puts them in the waiting room of the call their link is for. */
export async function askToJoinAction(callId: string, key: string): Promise<
  { ok: true; person: string; secret: string; name: string } | { ok: false; error: "ended" | "invalid" | "busy" | "early" | "over" | "locked" }
> {
  if (!/^[0-9a-f-]{36}$/.test(callId) || !/^[\w-]{20,100}$/.test(key)) return { ok: false, error: "invalid" };
  if (!(await allow(`call:ask:${await clientKey()}`, 30, 600))) return { ok: false, error: "busy" };
  const secret = randomToken(32);
  try {
    const [row] = await withApplicant(null, (tx) =>
      tx<{ person: string; name: string }[]>`select * from hub.applicant_ask_to_join(${callId}, ${inviteHash(key)}, ${personSecretHash(secret)})`);
    return { ok: true, person: row!.person, secret, name: row!.name };
  } catch (e) {
    const m = (e as Error).message ?? "";
    return { ok: false, error: m.includes("over:") ? "over" : m.includes("locked:") ? "locked" : m.includes("ended") ? "ended" : m.includes("too_early") ? "early" : m.includes("full") ? "busy" : "invalid" };
  }
}

/** A team link's "Ask to join": puts another team member in the waiting room until an admin lets them in. */
export async function teamAskToJoinAction(callId: string, key: string, name: string): Promise<
  { ok: true; person: string; secret: string } | { ok: false; error: "ended" | "invalid" | "busy" | "name" | "over" | "locked" }
> {
  if (!/^[0-9a-f-]{36}$/.test(callId) || !/^[\w-]{20,100}$/.test(key)) return { ok: false, error: "invalid" };
  if (typeof name !== "string" || !name.trim()) return { ok: false, error: "name" };
  if (!(await allow(`call:team-ask:${await clientKey()}`, 30, 600))) return { ok: false, error: "busy" };
  const secret = randomToken(32);
  try {
    const [row] = await withApplicant(null, (tx) =>
      tx<{ id: string }[]>`select hub.team_ask_to_join(${callId}, ${teamInviteHash(key)}, ${personSecretHash(secret)}, ${name}) as id`);
    return { ok: true, person: row!.id, secret };
  } catch (e) {
    const m = (e as Error).message ?? "";
    return { ok: false, error: m.includes("over:") ? "over" : m.includes("locked:") ? "locked" : m.includes("ended") ? "ended" : m.includes("full") ? "busy" : m.includes("validation") ? "name" : "invalid" };
  }
}

/**
 * A Sprout2STEM meeting link's "Ask to join": puts the person in the meeting's waiting room until an
 * admin lets them in. The link is shared with a group, so each network gets 10 tries per meeting in
 * ten minutes (and 30 across all meetings): a couple of people can't use up the meeting's own limits
 * (hub.meeting_ask_to_join: 40 waiting at once, 200 in ten minutes) and shut everyone else out.
 */
export async function meetingAskToJoinAction(slug: string, name: string): Promise<
  { ok: true; person: string; secret: string; callId: string } | { ok: false; error: "ended" | "invalid" | "busy" | "name" | "locked" }
> {
  if (typeof slug !== "string" || !/^[a-z0-9-]{3,60}$/.test(slug)) return { ok: false, error: "invalid" };
  if (typeof name !== "string" || !name.trim()) return { ok: false, error: "name" };
  const client = await clientKey();
  if (!(await allow(`call:meeting-ask:${client}`, 30, 600))) return { ok: false, error: "busy" };
  if (!(await allow(`call:meeting-ask:${slug}:${client}`, 10, 600))) return { ok: false, error: "busy" };
  const secret = randomToken(32);
  try {
    const [row] = await withApplicant(null, async (tx) => {
      const [id] = await tx<{ id: string }[]>`select hub.meeting_ask_to_join(${slug}, ${personSecretHash(secret)}, ${name}) as id`;
      const [m] = await tx<{ id: string }[]>`select id from hub.meeting_info(${slug})`;
      return [{ person: id!.id, callId: m!.id }];
    });
    return { ok: true, person: row!.person, secret, callId: row!.callId };
  } catch (e) {
    const m = (e as Error).message ?? "";
    return { ok: false, error: m.includes("locked:") ? "locked" : m.includes("ended") ? "ended" : m.includes("full") ? "busy" : m.includes("validation") ? "name" : "invalid" };
  }
}
