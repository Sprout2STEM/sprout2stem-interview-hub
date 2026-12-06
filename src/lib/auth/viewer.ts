import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import { config } from "@/lib/config";
import { authSql, withApplicant, withStaff } from "@/lib/db/context";
import { readSession, type SessionRecord } from "./session";

export type Role = "super_admin" | "president" | "coordinator" | "department_lead" | "interviewer";
export const MFA_ROLES: Role[] = ["super_admin", "president", "coordinator", "department_lead"];

export interface StaffInfo {
  staffMemberId: string;
  displayName: string;
  confidentialityAcknowledged: boolean;
  roles: { role: Role; departmentId: string | null }[];
}

export interface Viewer {
  session: SessionRecord;
  userId: string;
  email: string;
  staff: StaffInfo | null;
  totpEnrolled: boolean;
  hasApplicantProfile: boolean;
}

export const getViewer = cache(async (): Promise<Viewer | null> => {
  const session = await readSession();
  if (!session) return null;
  const staff = await withStaff(session.userId, async (tx) => {
    const [m] = await tx<{ id: string; display_name: string; confidentiality_ack_at: Date | null }[]>`
      select id, display_name, confidentiality_ack_at from hub.staff_members
      where user_id = ${session.userId} and chapter_id = hub.chapter() and status = 'active'`;
    if (!m) return null;
    const roles = await tx<{ role: Role; department_id: string | null }[]>`
      select role, department_id from hub.role_assignments
      where staff_member_id = ${m.id} and revoked_at is null and (expires_at is null or expires_at > now())`;
    return {
      staffMemberId: m.id,
      displayName: m.display_name,
      confidentialityAcknowledged: !!m.confidentiality_ack_at,
      roles: roles.map((r) => ({ role: r.role, departmentId: r.department_id })),
    } satisfies StaffInfo;
  });
  const [factor] = await authSql()<{ confirmed_at: Date | null }[]>`select confirmed_at from hub_auth.totp_factors where user_id = ${session.userId}`;
  const profile = await withApplicant(session.userId, (tx) => tx`select 1 from hub.applicant_profiles where user_id = ${session.userId}`);
  return {
    session,
    userId: session.userId,
    email: session.email,
    staff,
    totpEnrolled: !!factor?.confirmed_at,
    hasApplicantProfile: profile.length > 0,
  };
});

export function hasRole(viewer: Viewer | null, ...roles: Role[]): boolean {
  return !!viewer?.staff?.roles.some((r) => roles.includes(r.role));
}

/** True when this person must use an authenticator app (leaders, unless STAFF_TWO_STEP=off). */
export function requiresMfa(viewer: Viewer): boolean {
  return config().STAFF_TWO_STEP === "required" && hasRole(viewer, ...MFA_ROLES);
}

/** True when this session has done every sign-in step the site requires for this person. */
export function twoStepSatisfied(viewer: Viewer): boolean {
  return !requiresMfa(viewer) || !!viewer.session.mfaVerifiedAt;
}

/** Server-side gate for every staff page and action. The database enforces the same rules again. */
export async function requireStaff(opts: { roles?: Role[]; allowSetup?: boolean } = {}): Promise<Viewer & { staff: StaffInfo }> {
  const viewer = await getViewer();
  if (!viewer) redirect("/sign-in?next=/hub");
  if (!viewer.staff) redirect("/portal");
  if (!opts.allowSetup) {
    if (requiresMfa(viewer) && !viewer.totpEnrolled) redirect("/hub/security/setup");
    if (requiresMfa(viewer) && !viewer.session.mfaVerifiedAt) redirect("/hub/security/verify");
    if (!viewer.staff.confidentialityAcknowledged) redirect("/hub/welcome");
  }
  if (opts.roles && !hasRole(viewer, ...opts.roles)) redirect("/hub?denied=1");
  return viewer as Viewer & { staff: StaffInfo };
}

export async function requireApplicant(opts: { allowNoProfile?: boolean } = {}): Promise<Viewer> {
  const viewer = await getViewer();
  if (!viewer) redirect("/sign-in?next=/portal");
  if (viewer.staff) redirect("/hub");
  if (!viewer.hasApplicantProfile && !opts.allowNoProfile) redirect("/portal/welcome");
  return viewer;
}

export function roleLabel(role: Role): string {
  return {
    super_admin: "Super Admin",
    president: "President",
    coordinator: "Recruitment Coordinator",
    department_lead: "Department Lead",
    interviewer: "Interviewer",
  }[role];
}
