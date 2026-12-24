"use client";

import { usePathname } from "next/navigation";
import { Shore } from "./shapes";

/** The home page draws its own, taller sky (hero.tsx); every other public page gets the short strip. */
export function ShoreExceptHome() {
  return usePathname() === "/" ? null : <Shore />;
}
