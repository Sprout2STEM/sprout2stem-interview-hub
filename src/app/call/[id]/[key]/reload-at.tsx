"use client";

import { useEffect } from "react";

/** Reloads the page when joining opens, if that's within a day (timers can't wait longer). */
export function ReloadAt({ at }: { at: number }) {
  useEffect(() => {
    const wait = at - Date.now() + 1000;
    if (wait > 24 * 60 * 60 * 1000) return;
    const timer = setTimeout(() => window.location.reload(), Math.max(wait, 1000));
    return () => clearTimeout(timer);
  }, [at]);
  return null;
}
