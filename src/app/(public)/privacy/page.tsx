import type { Metadata } from "next";
import { SimpleMarkdown } from "@/components/simple-markdown";
import { Alert } from "@/components/ui";
import { currentNotice } from "@/lib/applicant/privacy";
import { withApplicant } from "@/lib/db/context";
import { Ink } from "@/components/ink";

export const metadata: Metadata = { title: "Privacy notice" };
export const dynamic = "force-dynamic";

export default async function PrivacyPage({ searchParams }: { searchParams: Promise<{ v?: string }> }) {
  const { v } = await searchParams;
  const audience = v === "teen" ? "teen" : v === "guardian" ? "guardian" : "applicant";
  const notice = await withApplicant(null, (tx) => currentNotice(tx, audience));
  return (
    <article className="card mx-3 my-6 rounded-[var(--radius-panel)] px-5 py-8 sm:mx-auto sm:my-10 sm:px-10 sm:py-10 max-w-2xl">
      <h1 className="text-[1.875rem] leading-tight sm:text-[2.25rem]"><Ink>{notice.title}</Ink></h1>
      <p className="mt-2 text-sm text-ink-3">Version {notice.version}</p>
      <nav aria-label="Versions" className="mt-3 flex flex-wrap gap-4 text-sm">
        <a href="/privacy">For applicants</a><a href="/privacy?v=teen">For applicants aged 13–17</a><a href="/privacy?v=guardian">For parents and guardians</a>
      </nav>
      {notice.status !== "approved" && <div className="mt-6"><Alert tone="warning" title="Draft">This notice is waiting for review by an adult adviser and may change before real applications open.</Alert></div>}
      <div className="mt-8 leading-relaxed text-ink-2"><SimpleMarkdown source={notice.body_md} /></div>
      <section aria-labelledby="sky-privacy" className="mt-8 border-t border-white/10 pt-6 leading-relaxed text-ink-2">
        <h2 id="sky-privacy" className="text-[1.2rem] text-ink">The clock and weather on the home page</h2>
        <p className="mt-2">
          The home page shows the time and weather for your town. Our host tells our server your approximate location (city level, from your
          internet connection), and our server asks Open-Meteo for the weather there, using only a rounded location (about 10 km). Nothing about
          you is sent to Open-Meteo, and nothing is stored. If you choose another place, it&apos;s remembered in a cookie on your device only,
          until you pick &ldquo;Use my location&rdquo;.
        </p>
      </section>
    </article>
  );
}
