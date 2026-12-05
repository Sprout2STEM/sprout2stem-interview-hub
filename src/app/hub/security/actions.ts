"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { markMfaVerified } from "@/lib/auth/session";
import { generateTotpSecret, verifyTotp } from "@/lib/auth/totp";
import { getViewer } from "@/lib/auth/viewer";
import { allow } from "@/lib/auth/rate-limit";
import { decryptField, encryptField, hmac, randomToken } from "@/lib/crypto";
import { config } from "@/lib/config";
import { authSql, withStaff } from "@/lib/db/context";
import { safeNext } from "@/lib/request";

export interface TotpState {
  error: string | null;
  recoveryCodes?: string[];
}

const hashRecovery = (code: string) => hmac(config().SESSION_PEPPER, `recovery:${code.replace(/[^A-Za-z0-9]/g, "").toUpperCase()}`);

async function staffViewer() {
  const v = await getViewer();
  if (!v?.staff) redirect("/sign-in?next=/hub");
  return v;
}

export async function beginTotpSetup(): Promise<void> {
  const v = await staffViewer();
  const [existing] = await authSql()<{ confirmed_at: Date | null }[]>`select confirmed_at from hub_auth.totp_factors where user_id = ${v.userId}`;
  if (existing?.confirmed_at && !v.session.mfaVerifiedAt) redirect("/hub/security/verify");
  await authSql()`
    insert into hub_auth.totp_factors (user_id, secret_enc) values (${v.userId}, ${encryptField(generateTotpSecret())})
    on conflict (user_id) do update set secret_enc = excluded.secret_enc, confirmed_at = null, last_used_step = null, recovery_codes = '[]'::jsonb`;
  revalidatePath("/hub/security/setup");
}

export async function confirmTotp(_prev: TotpState, form: FormData): Promise<TotpState> {
  const v = await staffViewer();
  if (!(await allow(`totp:${v.userId}`, 10, 900))) return { error: "Too many attempts. Wait 15 minutes." };
  const [f] = await authSql()<{ secret_enc: string; confirmed_at: Date | null }[]>`select secret_enc, confirmed_at from hub_auth.totp_factors where user_id = ${v.userId}`;
  if (!f) return { error: "Start the setup again." };
  const step = verifyTotp(decryptField(f.secret_enc)!, String(form.get("code") ?? ""), null);
  if (step === null) return { error: "That code didn't match. Check your authenticator app's time and try the newest code." };
  const codes = Array.from({ length: 8 }, () => randomToken(6).replace(/[^A-Za-z0-9]/g, "").slice(0, 8).toUpperCase().padEnd(8, "X"));
  await authSql()`update hub_auth.totp_factors set confirmed_at = now(), last_used_step = ${step},
                  recovery_codes = ${authSql().json(codes.map(hashRecovery))} where user_id = ${v.userId}`;
  await markMfaVerified(v.session.id);
  await withStaff(v.userId, (tx) => tx`select hub.audit('security.totp_enrolled', 'user', ${v.userId})`);
  return { error: null, recoveryCodes: codes };
}

export async function verifyTotpAction(_prev: TotpState, form: FormData): Promise<TotpState> {
  const v = await staffViewer();
  if (!(await allow(`totp:${v.userId}`, 10, 900))) return { error: "Too many attempts. Wait 15 minutes." };
  const [f] = await authSql()<{ secret_enc: string; last_used_step: string | null; recovery_codes: string[] }[]>`
    select secret_enc, last_used_step, recovery_codes from hub_auth.totp_factors where user_id = ${v.userId} and confirmed_at is not null`;
  if (!f) redirect("/hub/security/setup");
  const input = String(form.get("code") ?? "").trim();
  if (/^\d{6}$/.test(input.replace(/\s/g, ""))) {
    const step = verifyTotp(decryptField(f.secret_enc)!, input, f.last_used_step === null ? null : Number(f.last_used_step));
    if (step === null) return { error: "That code didn't match. Use the newest code from your authenticator app." };
    await authSql()`update hub_auth.totp_factors set last_used_step = ${step} where user_id = ${v.userId}`;
  } else {
    const h = hashRecovery(input);
    if (!f.recovery_codes.includes(h)) return { error: "That recovery code isn't valid." };
    await authSql()`update hub_auth.totp_factors set recovery_codes = ${authSql().json(f.recovery_codes.filter((c) => c !== h))} where user_id = ${v.userId}`;
    await withStaff(v.userId, (tx) => tx`select hub.audit('security.recovery_code_used', 'user', ${v.userId})`);
  }
  await markMfaVerified(v.session.id);
  redirect(safeNext(form.get("next"), "/hub"));
}

export async function acknowledgeConfidentiality(): Promise<void> {
  const v = await staffViewer();
  await withStaff(v.userId, async (tx) => {
    await tx`update hub.staff_members set confidentiality_ack_at = now() where user_id = ${v.userId} and chapter_id = hub.chapter()`;
    await tx`insert into hub.consent_records (chapter_id, user_id, kind, notice_version) values (hub.chapter(), ${v.userId}, 'staff_confidentiality', 'staff-2026-12')`;
    await tx`select hub.audit('staff.confidentiality_acknowledged', 'user', ${v.userId})`;
  });
  redirect("/hub");
}
