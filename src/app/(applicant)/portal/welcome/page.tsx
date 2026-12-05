import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ProfileForm } from "./profile-form";
import { currentNotice } from "@/lib/applicant/privacy";
import { requireApplicant } from "@/lib/auth/viewer";
import { AGE_COOKIE } from "@/lib/constants";
import { withApplicant } from "@/lib/db/context";

export const metadata: Metadata = { title: "Set up your profile" };

export default async function WelcomePage() {
  const viewer = await requireApplicant({ allowNoProfile: true });
  if (viewer.hasApplicantProfile) redirect("/portal");
  const age = (await cookies()).get(AGE_COOKIE)?.value;
  if (age !== "13_17" && age !== "18_plus") redirect("/start");
  const notice = await withApplicant(viewer.userId, (tx) => currentNotice(tx, age === "13_17" ? "teen" : "applicant"));
  return (
    <div>
      <h1 className="text-[2rem]">Set up your profile</h1>
      <p className="mt-2 text-ink-2">This takes about two minutes. You&apos;ll write your application next.</p>
      <div className="mt-8">
        <ProfileForm email={viewer.email} ageGroup={age} notice={notice} />
      </div>
    </div>
  );
}
