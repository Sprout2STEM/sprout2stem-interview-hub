"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireApplicant } from "@/lib/auth/viewer";
import { withApplicant } from "@/lib/db/context";

export async function respondOfferAction(_prev: { error: string | null; ok: string | null }, form: FormData) {
  const viewer = await requireApplicant();
  const p = z.object({ offer_id: z.uuid(), response: z.enum(["accepted", "declined"]) }).safeParse(Object.fromEntries(form));
  if (!p.success) return { error: "Choose accept or decline.", ok: null };
  try {
    await withApplicant(viewer.userId, (tx) => tx`select hub.respond_offer(${p.data.offer_id}, ${p.data.response})`);
  } catch (e) {
    const m = (e as Error).message;
    return { error: m.includes("expired") ? "The response date has passed." : m.includes("responded") ? "You've already responded." : "We couldn't record your response. Try again.", ok: null };
  }
  revalidatePath("/portal/decision");
  return { error: null, ok: p.data.response === "accepted" ? "You accepted. Welcome to Sprout2STEM!" : "You declined. Thank you for letting us know." };
}
