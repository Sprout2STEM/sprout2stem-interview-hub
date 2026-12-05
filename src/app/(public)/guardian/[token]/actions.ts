"use server";

import { allow } from "@/lib/auth/rate-limit";
import { hashGuardianToken } from "@/lib/crypto";
import { withApplicant } from "@/lib/db/context";
import { clientKey } from "@/lib/request";

export async function acknowledgeAction(_prev: { error: string | null; ok: boolean }, form: FormData) {
  if (!(await allow(`guardian:${await clientKey()}`, 20, 3600))) return { error: "Too many attempts. Try again later.", ok: false };
  const token = String(form.get("token") ?? "");
  const name = String(form.get("name") ?? "").trim();
  if (form.get("confirm") !== "on") return { error: "Tick the box to confirm you've read the information.", ok: false };
  if (name.length < 2) return { error: "Enter your full name.", ok: false };
  const ok = await withApplicant(null, async (tx) => {
    const [r] = await tx<{ ok: boolean }[]>`select hub.acknowledge_guardian(${hashGuardianToken(token)}, ${name}) as ok`;
    return !!r?.ok;
  });
  return ok ? { error: null, ok: true } : { error: "This link is no longer valid. Ask the applicant to send a new one.", ok: false };
}
