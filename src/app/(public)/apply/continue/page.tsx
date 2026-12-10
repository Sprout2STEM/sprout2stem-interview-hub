import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { redeemProblem } from "../messages";
import { INVITE_COOKIE } from "@/lib/access-code";
import { getViewer } from "@/lib/auth/viewer";
import { withApplicant } from "@/lib/db/context";

export const dynamic = "force-dynamic";

/**
 * Uses the application password remembered by /apply: starts (or updates) the signed-in applicant's
 * application for that password's department, then opens it. Applicants get here after checking the
 * password while signed in, after signing in, or after setting up their profile. Using a password
 * again is harmless (the same person, same department), so the remembered hash simply expires.
 */
export default async function ContinueWithCode() {
  const hash = (await cookies()).get(INVITE_COOKIE)?.value;
  const viewer = await getViewer();
  if (!viewer) redirect(hash ? "/sign-in?next=/apply/continue" : "/apply");
  if (viewer.staff) redirect("/apply?problem=staff");
  if (!hash || !/^[0-9a-f]{64}$/.test(hash)) redirect("/portal");
  if (!viewer.hasApplicantProfile) redirect("/portal/welcome");
  let problem: string | null = null;
  try {
    await withApplicant(viewer.userId, (tx) => tx`select hub.redeem_invite(${hash})`);
  } catch (e) {
    problem = redeemProblem((e as Error).message);
  }
  redirect(problem ? `/apply?problem=${problem}` : "/portal/application?opened=1");
}
