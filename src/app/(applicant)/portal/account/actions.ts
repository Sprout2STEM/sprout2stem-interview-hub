"use server";

import { revalidatePath } from "next/cache";
import { requestSignInCode, verifySignInCode } from "@/lib/auth/codes";
import { requireApplicant } from "@/lib/auth/viewer";
import { withApplicant } from "@/lib/db/context";
import { clientKey } from "@/lib/request";

export interface DeletionState {
  step: "start" | "code" | "done";
  error: string | null;
  devCode?: string;
}

/**
 * Data deletion request. The applicant confirms with a fresh emailed code (so someone using an
 * unattended signed-in device can't trigger it). The request withdraws any active application;
 * the coordinator or President completes the deletion within 30 days.
 */
export async function deletionAction(prev: DeletionState, form: FormData): Promise<DeletionState> {
  const viewer = await requireApplicant();
  if (form.get("intent") === "send") {
    const res = await requestSignInCode(viewer.email, await clientKey(), "step_up");
    if (!res.ok) return { step: "start", error: res.reason === "rate_limited" ? "Too many codes requested. Try again later." : "We couldn't send a confirmation email. Contact the recruitment team." };
    return { step: "code", error: null, devCode: res.devCode };
  }
  const res = await verifySignInCode(viewer.email, String(form.get("code") ?? ""), "step_up");
  if (!res.ok || res.userId !== viewer.userId) return { ...prev, step: "code", error: "That code isn't right or has expired." };
  await withApplicant(viewer.userId, async (tx) => {
    const active = await tx<{ id: string }[]>`select id from hub.applications where applicant_user_id = ${viewer.userId} and status <> 'withdrawn'`;
    for (const a of active) await tx`select hub.withdraw_application(${a.id}, 'Data deletion requested')`;
    await tx`select hub.request_deletion(${String(form.get("note") ?? "").slice(0, 1000)})`;
  });
  revalidatePath("/portal");
  return { step: "done", error: null };
}
