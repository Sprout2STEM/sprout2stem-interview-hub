import { connection } from "next/server";
import { getPublicData } from "@/lib/public";

/**
 * Until an adult adviser approves real use, the Hub runs in synthetic-data mode and says so on
 * every page, so nobody enters real personal information by mistake. The banner disappears when the
 * President switches the data mode to real (Organization → Privacy and launch).
 */
export async function DemoBanner() {
  await connection(); // always render per request: the mode must never be baked into a static page
  let mode = "synthetic";
  try {
    mode = (await getPublicData()).dataMode;
  } catch {
    mode = "unavailable";
  }
  if (mode === "real") return null;
  return (
    <div role="note" className="border-b border-pollen/40 bg-pollen-tint px-4 py-2 text-center text-sm text-ink">
      {mode === "unavailable" ? (
        <>The Interview Hub can&apos;t reach its database right now.</>
      ) : (
        <>
          <strong>Not open to real applicants yet.</strong> Until Sprout2STEM&apos;s adult adviser approves the Hub, please don&apos;t enter real personal information.
        </>
      )}
    </div>
  );
}
