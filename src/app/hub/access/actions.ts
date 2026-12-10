"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { accessCodeHash, generateAccessCode } from "@/lib/access-code";
import { requireStaff } from "@/lib/auth/viewer";
import { config } from "@/lib/config";
import { withStaff } from "@/lib/db/context";
import { formatDate } from "@/lib/format";
import { staffError } from "@/lib/staff/errors";

export interface GenerateState {
  error: string | null;
  code?: string;
  department?: string;
  link?: string;
  expires?: string | null;
  label?: string | null;
}

const schema = z.object({
  track_id: z.uuid({ error: "Choose a department." }),
  label: z.string().trim().max(120).optional(),
  expires_days: z.enum(["7", "14", "30", "never"]).default("14"),
  lock: z.literal("on").optional(),
});

/** Generates an application password for one department. The password is shown once and only its hash is kept. */
export async function generateCodeAction(_prev: GenerateState, form: FormData): Promise<GenerateState> {
  const viewer = await requireStaff({ roles: ["president", "coordinator"] });
  const p = schema.safeParse(Object.fromEntries(form));
  if (!p.success) return { error: p.error.issues[0]!.message };
  const code = generateAccessCode();
  const expires = p.data.expires_days === "never" ? null : new Date(Date.now() + Number(p.data.expires_days) * 86_400_000);
  try {
    const department = await withStaff(viewer.userId, async (tx) => {
      await tx`select hub.create_invite(${p.data.track_id}, ${accessCodeHash(code)}, ${p.data.label ?? null}, ${expires}, ${p.data.lock === "on"})`;
      const [t] = await tx<{ name: string }[]>`select d.name from hub.tracks t join hub.departments d on d.id = t.department_id where t.id = ${p.data.track_id}`;
      return t?.name ?? "the department";
    });
    revalidatePath("/hub/access");
    return {
      error: null, code, department, link: `${config().APP_BASE_URL}/apply`,
      expires: expires ? formatDate(expires) : null, label: p.data.label || null,
    };
  } catch (e) {
    return { error: staffError(e) };
  }
}

export async function revokeCodeAction(_prev: { error: string | null; ok?: string | null }, form: FormData) {
  const viewer = await requireStaff({ roles: ["president", "coordinator"] });
  const id = z.uuid().safeParse(form.get("invite_id"));
  if (!id.success) return { error: "That password wasn't found." };
  try {
    await withStaff(viewer.userId, (tx) => tx`select hub.revoke_invite(${id.data})`);
  } catch (e) {
    return { error: staffError(e) };
  }
  revalidatePath("/hub/access");
  return { error: null, ok: "Turned off. It can't be used any more." };
}

export async function setRequiredAction(_prev: { error: string | null; ok?: string | null }, form: FormData) {
  const viewer = await requireStaff({ roles: ["president", "coordinator", "super_admin"] });
  const required = form.get("required") === "true";
  try {
    await withStaff(viewer.userId, (tx) => tx`select hub.set_invites_required(${required})`);
  } catch (e) {
    return { error: staffError(e) };
  }
  revalidatePath("/hub/access");
  revalidatePath("/");
  return { error: null, ok: required ? "Applying now needs an application password." : "Anyone can now start an application without a password." };
}
