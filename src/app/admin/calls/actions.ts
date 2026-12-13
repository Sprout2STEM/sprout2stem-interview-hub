"use server";

import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/admin/auth";
import { inviteHash, inviteKey, inviteUrl, personSecretHash, teamInviteHash, teamInviteKey, teamInviteUrl } from "@/lib/call/keys";
import { randomToken } from "@/lib/crypto";
import { defaultChapterId, withApplicant } from "@/lib/db/context";
import { sendQueuedSoon } from "@/lib/email/notify-team";
import { enqueueEmail } from "@/lib/email/queue";
import { callInvite } from "@/lib/email/templates";

const isUuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);

/** Turns a database refusal ("full: …", "ended: …", "validation: …", "conflict: …") into a sentence. */
function reason(e: unknown): string {
  const m = (e as Error).message ?? "";
  const text = m.match(/^(?:full|ended|validation|conflict|over): (.+)$/)?.[1];
  return text ? text.charAt(0).toUpperCase() + text.slice(1) + "." : "Something went wrong. Please try again.";
}

/** "Start interview call" on a request: opens its call (or the one already open) and goes there. */
export async function startCallAction(fd: FormData): Promise<void> {
  const session = await requireAdmin();
  const requestId = fd.get("request");
  if (!isUuid(requestId)) redirect("/admin");
  const [r] = await withApplicant(null, (tx) =>
    tx<{ first_name: string; last_name: string }[]>`select first_name, last_name from hub.admin_get_request(${session}, ${requestId})`);
  if (!r) redirect("/admin");
  const fresh = randomUUID();
  const [row] = await withApplicant(null, (tx) => tx<{ id: string }[]>`
    select hub.admin_start_call(${session}, ${requestId}, ${fresh}, ${inviteHash(inviteKey(fresh))},
                                ${`Interview: ${r.first_name} ${r.last_name.slice(0, 1)}.`}) as id`);
  redirect(`/admin/calls/${row!.id}`);
}

export async function joinCallAsTeamAction(callId: string, name: string): Promise<{ ok: true; person: string; secret: string } | { ok: false; error: string }> {
  const session = await requireAdmin();
  if (!isUuid(callId)) return { ok: false, error: "This call doesn't exist." };
  const secret = randomToken(32);
  try {
    const [row] = await withApplicant(null, (tx) =>
      tx<{ id: string }[]>`select hub.admin_join_call(${session}, ${callId}, ${name}, ${personSecretHash(secret)}) as id`);
    return { ok: true, person: row!.id, secret };
  } catch (e) {
    return { ok: false, error: reason(e) };
  }
}

export async function admitAction(callId: string, person: string, admit: boolean): Promise<{ ok: boolean; error?: string }> {
  const session = await requireAdmin();
  if (!isUuid(callId) || !isUuid(person)) return { ok: false, error: "Not found." };
  try {
    await withApplicant(null, (tx) => tx`select hub.admin_admit(${session}, ${callId}, ${person}, ${admit})`);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: reason(e) };
  }
}

export async function endCallAction(callId: string): Promise<void> {
  const session = await requireAdmin();
  if (isUuid(callId)) await withApplicant(null, (tx) => tx`select hub.admin_end_call(${session}, ${callId})`);
}

export async function setBackupAction(callId: string, url: string): Promise<{ ok: boolean; error?: string }> {
  const session = await requireAdmin();
  if (!isUuid(callId)) return { ok: false, error: "Not found." };
  try {
    await withApplicant(null, (tx) => tx`select hub.admin_set_backup(${session}, ${callId}, ${url})`);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: reason(e) };
  }
}

/** Emails the invite link to the applicant from the Sprout2STEM Gmail (at most once a minute). */
export async function emailInviteAction(callId: string): Promise<{ ok: boolean; error?: string }> {
  const session = await requireAdmin();
  if (!isUuid(callId)) return { ok: false, error: "Not found." };
  const [info] = await withApplicant(null, (tx) => tx<{ title: string; status: string; backup_url: string | null; applicant_email: string }[]>`
    select title, status, backup_url, applicant_email from hub.admin_call_info(${session}, ${callId})`);
  if (!info) return { ok: false, error: "Not found." };
  if (info.status !== "open") return { ok: false, error: "This call has ended." };
  const rendered = callInvite({ title: info.title, url: inviteUrl(callId), backupUrl: info.backup_url });
  await withApplicant(null, (tx) => enqueueEmail(tx, {
    to: info.applicant_email, userId: null, template: "call.invite", rendered, priority: 1,
    key: `call_invite:${callId}:${Math.floor(Date.now() / 60_000)}`,
  }));
  sendQueuedSoon(await defaultChapterId());
  return { ok: true };
}

/** "Create a team link" / "Make a new link": a link other team members open to ask to join. The old one stops working. */
export async function newTeamLinkAction(callId: string): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const session = await requireAdmin();
  if (!isUuid(callId)) return { ok: false, error: "Not found." };
  try {
    const [row] = await withApplicant(null, (tx) => tx<{ v: number }[]>`select hub.admin_team_link_version(${session}, ${callId}) as v`);
    const next = row!.v + 1;
    await withApplicant(null, (tx) => tx`select hub.admin_new_team_link(${session}, ${callId}, ${next}, ${teamInviteHash(teamInviteKey(callId, next))})`);
    return { ok: true, url: teamInviteUrl(callId, next) };
  } catch (e) {
    return { ok: false, error: reason(e) };
  }
}
