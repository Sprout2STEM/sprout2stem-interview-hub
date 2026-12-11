"use server";

import { allow } from "@/lib/auth/rate-limit";
import { inviteHash, personSecretHash } from "@/lib/call/keys";
import { randomToken } from "@/lib/crypto";
import { withApplicant } from "@/lib/db/context";
import { clientKey } from "@/lib/request";

/** The applicant's "Ask to join": puts them in the waiting room of the call their link is for. */
export async function askToJoinAction(callId: string, key: string): Promise<
  { ok: true; person: string; secret: string; name: string } | { ok: false; error: "ended" | "invalid" | "busy" | "early" }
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
    return { ok: false, error: m.includes("ended") ? "ended" : m.includes("too_early") ? "early" : m.includes("full") ? "busy" : "invalid" };
  }
}
