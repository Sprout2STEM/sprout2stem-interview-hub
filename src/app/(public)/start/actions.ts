"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { config } from "@/lib/config";
import { AGE_COOKIE } from "@/lib/constants";

/**
 * Age screen. Under-13 answers store NOTHING (no cookie, no database row, no log entry) and lead
 * to an explanation page. Otherwise only the age group is kept in a short-lived cookie until
 * the applicant creates their profile.
 */
export async function chooseAgeGroup(_prev: { error: string | null }, form: FormData): Promise<{ error: string | null }> {
  const value = form.get("age_group");
  if (value === "under_13") redirect("/start/not-eligible");
  if (value !== "13_17" && value !== "18_plus") return { error: "Choose your age group to continue." };
  const jar = await cookies();
  jar.set(AGE_COOKIE, value, { httpOnly: true, sameSite: "lax", secure: config().APP_ENV === "production", path: "/", maxAge: 60 * 60 });
  redirect("/sign-in?next=/portal/welcome&new=1");
}
