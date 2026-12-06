"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ensureUser } from "@/lib/auth/codes";
import { revokeAllSessions } from "@/lib/auth/session";
import { requireStaff } from "@/lib/auth/viewer";
import { tombstoneHash } from "@/lib/crypto";
import { withStaff } from "@/lib/db/context";
import { enqueueEmail } from "@/lib/email/queue";
import { runTick } from "@/lib/jobs/tick";
import { staffError } from "@/lib/staff/errors";

export interface S { error: string | null; ok?: string | null }

// ───────── Members and roles ─────────

export async function inviteMemberAction(_prev: S, form: FormData): Promise<S> {
  const viewer = await requireStaff({ roles: ["super_admin", "president", "coordinator"] });
  const p = z.object({
    email: z.email({ error: "Enter a valid email." }), display_name: z.string().trim().min(2, "Enter a name.").max(100),
    role: z.enum(["super_admin", "president", "coordinator", "department_lead", "interviewer"]),
    department_id: z.uuid().optional().or(z.literal("")),
  }).safeParse(Object.fromEntries(form));
  if (!p.success) return { error: p.error.issues[0]!.message };
  const d = p.data;
  if (d.role === "department_lead" && !d.department_id) return { error: "Choose the department this lead is responsible for." };
  try {
    const userId = await ensureUser(d.email);
    await withStaff(viewer.userId, async (tx) => {
      const isApplicant = await tx`select 1 from hub.applicant_profiles p join hub.applications a on a.applicant_user_id = p.user_id where p.user_id = ${userId}`;
      if (isApplicant.length) throw new Error("validation: this person has an application; staff and applicant accounts must be separate");
      const [m] = await tx<{ id: string }[]>`
        insert into hub.staff_members (chapter_id, user_id, display_name, email) values (hub.chapter(), ${userId}, ${d.display_name}, ${d.email.toLowerCase()})
        on conflict (chapter_id, user_id) do update set status = 'active', display_name = excluded.display_name returning id`;
      await tx`insert into hub.role_assignments (chapter_id, staff_member_id, role, department_id, granted_by)
               values (hub.chapter(), ${m!.id}, ${d.role}, ${["super_admin", "president", "coordinator"].includes(d.role) ? null : d.department_id || null}, ${viewer.userId})`;
      await tx`select hub.audit('staff.role_granted', 'staff_member', ${m!.id}, ${tx.json({ role: d.role })})`;
    });
  } catch (e) {
    const m = (e as Error).message;
    return { error: m.includes("staff and applicant") ? "This person has an application. Staff and applicant accounts must be separate." : staffError(e) };
  }
  revalidatePath("/hub/organization/members");
  return { error: null, ok: `${d.display_name} can now sign in with ${d.email}.` };
}

export async function revokeRoleAction(_prev: S, form: FormData): Promise<S> {
  const viewer = await requireStaff({ roles: ["super_admin", "president", "coordinator"] });
  const id = z.uuid().safeParse(form.get("id"));
  if (!id.success) return { error: "Invalid role." };
  try {
    const rows = await withStaff(viewer.userId, async (tx) => {
      const r = await tx`update hub.role_assignments set revoked_at = now() where id = ${id.data} and revoked_at is null returning id`;
      if (r.length) await tx`select hub.audit('staff.role_revoked', 'role_assignment', ${id.data})`;
      return r;
    });
    if (!rows.length) return { error: "You can't change that role." };
  } catch (e) {
    return { error: staffError(e) };
  }
  revalidatePath("/hub/organization/members");
  return { error: null, ok: "Role removed." };
}

export async function deactivateMemberAction(_prev: S, form: FormData): Promise<S> {
  const viewer = await requireStaff({ roles: ["super_admin", "president"] });
  const id = z.uuid().safeParse(form.get("id"));
  if (!id.success) return { error: "Invalid member." };
  if (id.data === viewer.staff.staffMemberId) return { error: "You can't deactivate yourself." };
  try {
    const userId = await withStaff(viewer.userId, async (tx) => {
      const [m] = await tx<{ user_id: string }[]>`update hub.staff_members set status = 'deactivated' where id = ${id.data} returning user_id`;
      if (m) await tx`select hub.audit('staff.deactivated', 'staff_member', ${id.data})`;
      return m?.user_id;
    });
    if (!userId) return { error: "Member not found." };
    await revokeAllSessions(userId);
  } catch (e) {
    return { error: staffError(e) };
  }
  revalidatePath("/hub/organization/members");
  return { error: null, ok: "Member deactivated and signed out everywhere." };
}

export async function resetMfaAction(_prev: S, form: FormData): Promise<S> {
  const viewer = await requireStaff({ roles: ["super_admin", "president"] });
  const id = z.uuid().safeParse(form.get("id"));
  if (!id.success) return { error: "Invalid member." };
  if (id.data === viewer.staff.staffMemberId) return { error: "You can't reset your own authenticator. Use a recovery code." };
  try {
    await withStaff(viewer.userId, (tx) => tx`select hub.reset_staff_mfa(${id.data})`);
  } catch (e) {
    return { error: staffError(e) };
  }
  revalidatePath("/hub/organization/members");
  return { error: null, ok: "Authenticator removed and signed out everywhere. They'll set up a new one at their next sign-in." };
}

export async function grantAccessAction(_prev: S, form: FormData): Promise<S> {
  const viewer = await requireStaff({ roles: ["president", "super_admin"] });
  const p = z.object({
    staff_member_id: z.uuid(), scope: z.enum(["evaluations", "break_glass"]), cycle_id: z.uuid().optional().or(z.literal("")),
    reason: z.string().trim().min(10, "Give a reason of at least 10 characters.").max(500), hours: z.coerce.number().int().min(1).max(2880),
  }).safeParse(Object.fromEntries(form));
  if (!p.success) return { error: p.error.issues[0]!.message };
  try {
    await withStaff(viewer.userId, (tx) => tx`select hub.grant_access(${p.data.staff_member_id}, ${p.data.scope}, ${p.data.cycle_id || null}, ${p.data.reason}, ${p.data.hours})`);
  } catch (e) {
    return { error: staffError(e) };
  }
  revalidatePath("/hub/organization/members");
  return { error: null, ok: p.data.scope === "break_glass" ? "Emergency access opened for up to 2 hours. The President has been notified." : "Access granted and logged." };
}

export async function revokeAccessAction(_prev: S, form: FormData): Promise<S> {
  const viewer = await requireStaff({ roles: ["president", "super_admin"] });
  const id = z.uuid().safeParse(form.get("id"));
  if (!id.success) return { error: "Invalid grant." };
  try {
    await withStaff(viewer.userId, (tx) => tx`select hub.revoke_access(${id.data})`);
  } catch (e) {
    return { error: staffError(e) };
  }
  revalidatePath("/hub/organization/members");
  return { error: null, ok: "Access revoked." };
}

// ───────── Email outbox ─────────

export async function markEmailAction(_prev: S, form: FormData): Promise<S> {
  const viewer = await requireStaff({ roles: ["super_admin", "president", "coordinator"] });
  const p = z.object({ id: z.uuid(), status: z.enum(["manually_sent", "cancelled"]) }).safeParse(Object.fromEntries(form));
  if (!p.success) return { error: "Invalid email." };
  const rows = await withStaff(viewer.userId, async (tx) => {
    const r = await tx`update hub.outbound_emails set status = ${p.data.status}, sent_at = case when ${p.data.status} = 'manually_sent' then now() else null end
                       where id = ${p.data.id} returning id`;
    if (r.length) await tx`select hub.audit(${"email." + p.data.status}, 'email', ${p.data.id})`;
    return r;
  });
  revalidatePath("/hub/organization/outbox");
  return rows.length ? { error: null, ok: p.data.status === "manually_sent" ? "Marked as sent by hand." : "Cancelled." } : { error: "That email can't be changed." };
}

// ───────── Deletion requests ─────────

export async function logDeletionRequestAction(_prev: S, form: FormData): Promise<S> {
  const viewer = await requireStaff({ roles: ["super_admin", "president", "coordinator"] });
  const p = z.object({ email: z.email({ error: "Enter the applicant's email." }), note: z.string().trim().max(1000).optional() }).safeParse(Object.fromEntries(form));
  if (!p.success) return { error: p.error.issues[0]!.message };
  try {
    const found = await withStaff(viewer.userId, async (tx) => {
      const [u] = await tx<{ user_id: string }[]>`select user_id from hub.applicant_profiles where contact_email = ${p.data.email.toLowerCase()}`;
      if (!u) return false;
      await tx`insert into hub.deletion_requests (chapter_id, subject_user_id, requested_via, requester_note)
               values (hub.chapter(), ${u.user_id}, 'staff_logged', ${p.data.note ?? "Logged by staff"})`;
      await tx`select hub.audit('deletion.logged_by_staff', 'applicant', ${u.user_id})`;
      return true;
    });
    if (!found) return { error: "No applicant with that email. Check the spelling, or the data may already be deleted." };
  } catch (e) {
    return { error: staffError(e) };
  }
  revalidatePath("/hub/organization/deletions");
  return { error: null, ok: "Request logged. Complete it within 30 days." };
}

export async function executeDeletionAction(_prev: S, form: FormData): Promise<S> {
  const viewer = await requireStaff({ roles: ["super_admin", "president"] });
  const p = z.object({ id: z.uuid(), confirm: z.literal("delete", { error: 'Type "delete" to confirm.' }) }).safeParse(Object.fromEntries(form));
  if (!p.success) return { error: p.error.issues[0]!.message };
  try {
    await withStaff(viewer.userId, async (tx) => {
      const [r] = await tx<{ subject_user_id: string | null }[]>`select subject_user_id from hub.deletion_requests where id = ${p.data.id} and status = 'received'`;
      if (!r?.subject_user_id) throw new Error("not_found");
      const [prof] = await tx<{ email: string }[]>`select contact_email as email from hub.applicant_profiles where user_id = ${r.subject_user_id}`;
      await tx`select hub.execute_deletion(${p.data.id}, ${tombstoneHash(r.subject_user_id)})`;
      if (prof) {
        // Confirmation is queued without a user link so it survives the deletion; the address remains only in the email log (90-day provisional retention).
        await enqueueEmail(tx, {
          to: prof.email, userId: null, template: "deletion.completed",
          rendered: { subject: "Your Sprout2STEM data has been deleted", text: "As you asked, we've deleted your profile, application, interview records and evaluations from the Sprout2STEM Interview Hub. Backup copies expire within 14 days.\n\n— Sprout2STEM Recruitment" },
          priority: 0, key: `deletion-completed:${p.data.id}`,
        });
      }
    });
  } catch (e) {
    return { error: staffError(e) };
  }
  revalidatePath("/hub/organization/deletions");
  return { error: null, ok: "Data deleted, activity log entries pseudonymized and a restore tombstone recorded." };
}

// ───────── Launch, privacy, jobs ─────────

export async function recordAdviserApprovalAction(_prev: S, form: FormData): Promise<S> {
  const viewer = await requireStaff({ roles: ["super_admin", "president"] });
  const p = z.object({
    reference: z.string().trim().min(5, "Describe where the approval is recorded (at least 5 characters).").max(300),
    adviser: z.string().trim().min(2, "Enter the adviser's name.").max(120),
    confirm: z.literal("on", { error: "Confirm that the adviser reviewed every listed item." }),
  }).safeParse(Object.fromEntries(form));
  if (!p.success) return { error: p.error.issues[0]!.message };
  try {
    await withStaff(viewer.userId, (tx) => tx`select hub.record_launch_approval(${p.data.reference}, ${p.data.adviser})`);
  } catch (e) {
    return { error: staffError(e) };
  }
  revalidatePath("/hub/organization/settings");
  return { error: null, ok: "Adviser approval recorded." };
}

export async function setRetentionModeAction(_prev: S, form: FormData): Promise<S> {
  const viewer = await requireStaff({ roles: ["super_admin"] });
  const p = z.object({
    data_class: z.string().min(1).max(60),
    mode: z.enum(["report_only", "active"]),
    reference: z.string().trim().max(300).optional(),
  }).safeParse(Object.fromEntries(form));
  if (!p.success) return { error: "Invalid retention change." };
  if (p.data.mode === "active" && (p.data.reference ?? "").length < 5) return { error: "Describe where the adviser approved this rule (at least 5 characters)." };
  try {
    const changed = await withStaff(viewer.userId, async (tx) => {
      const rows = await tx`update hub.retention_policies set mode = ${p.data.mode}, adviser_review_ref = ${p.data.mode === "active" ? p.data.reference! : null}
                            where chapter_id = hub.chapter() and data_class = ${p.data.data_class} returning id`;
      if (rows.length) await tx`select hub.audit('retention.mode_changed', 'retention_policy', ${p.data.data_class}, ${tx.json({ mode: p.data.mode })})`;
      return rows.length;
    });
    if (!changed) return { error: "Rule not found." };
  } catch (e) {
    return { error: staffError(e) };
  }
  revalidatePath("/hub/organization/settings");
  return { error: null, ok: p.data.mode === "active" ? "Automatic deletion is on for this rule. It runs once a day." : "Back to report-only." };
}

export async function setDataModeAction(_prev: S, form: FormData): Promise<S> {
  const viewer = await requireStaff({ roles: ["super_admin"] });
  const mode = z.enum(["synthetic", "real"]).safeParse(form.get("mode"));
  if (!mode.success) return { error: "Choose a mode." };
  try {
    await withStaff(viewer.userId, async (tx) => {
      if (mode.data === "real") {
        const [a] = await tx<{ ok: boolean | null }[]>`select (value ->> 'approved')::boolean as ok from hub.platform_settings where chapter_id = hub.chapter() and key = 'adviser_launch_approval'`;
        if (!a?.ok) throw new Error("launch_blocked: record the adult adviser's approval before switching to real data");
        const [n] = await tx<{ n: number }[]>`select count(*)::int as n from hub.privacy_notices where chapter_id = hub.chapter() and status = 'approved'`;
        if ((n?.n ?? 0) < 3) throw new Error("launch_blocked: approve the applicant, teen and guardian privacy notices first");
      }
      await tx`insert into hub.platform_settings (chapter_id, key, value, updated_by) values (hub.chapter(), 'data_mode', ${tx.json(mode.data)}, ${viewer.userId})
               on conflict (chapter_id, key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now()`;
      await tx`select hub.audit('launch.data_mode_changed', 'chapter', null, ${tx.json({ mode: mode.data })})`;
    });
  } catch (e) {
    return { error: staffError(e) };
  }
  revalidatePath("/", "layout");
  return { error: null, ok: mode.data === "real" ? "Real-data mode is on. The demonstration banner is gone." : "Back in synthetic-data mode." };
}

export async function approveNoticeAction(_prev: S, form: FormData): Promise<S> {
  const viewer = await requireStaff({ roles: ["super_admin", "president"] });
  const p = z.object({ version: z.string().min(1), audience: z.enum(["applicant", "teen", "guardian"]), reference: z.string().trim().min(5, "Describe the adviser review (at least 5 characters).").max(300) }).safeParse(Object.fromEntries(form));
  if (!p.success) return { error: p.error.issues[0]!.message };
  const rows = await withStaff(viewer.userId, async (tx) => {
    const r = await tx`update hub.privacy_notices set status = 'approved', approved_ref = ${p.data.reference}
                       where chapter_id = hub.chapter() and version = ${p.data.version} and audience = ${p.data.audience} and status = 'draft' returning id`;
    if (r.length) await tx`select hub.audit('privacy.notice_approved', 'privacy_notice', ${p.data.audience + ":" + p.data.version}, ${tx.json({ reference: p.data.reference })})`;
    return r;
  });
  revalidatePath("/hub/organization/settings");
  return rows.length ? { error: null, ok: "Notice marked as approved." } : { error: "That notice is already approved or doesn't exist." };
}

export async function runJobsNowAction(): Promise<S> {
  await requireStaff({ roles: ["super_admin", "president"] });
  const r = await runTick();
  revalidatePath("/hub/organization/health");
  return { error: null, ok: `Jobs ran: ${r.emails.sent} sent, ${r.emails.manual} waiting for manual sending, ${r.released} releases, ${r.reminders} reminders.` };
}

export async function setNotificationEmailsAction(_prev: S, form: FormData): Promise<S> {
  const viewer = await requireStaff({ roles: ["super_admin", "president"] });
  const raw = String(form.get("emails") ?? "");
  const emails = raw.split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter(Boolean);
  if (emails.length > 5) return { error: "Add up to 5 addresses." };
  const bad = emails.find((e) => !z.email().safeParse(e).success);
  if (bad) return { error: `${bad} isn't a valid email address.` };
  try {
    await withStaff(viewer.userId, (tx) => tx`select hub.set_notification_emails(${emails})`);
  } catch (e) {
    return { error: staffError(e) };
  }
  revalidatePath("/hub/organization/settings");
  return { error: null, ok: emails.length ? "Saved. New interview requests will be emailed to these addresses." : "Saved. Interview requests won't be emailed to anyone." };
}
