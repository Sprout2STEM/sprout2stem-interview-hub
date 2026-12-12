import type { Metadata } from "next";
import { RequestForm } from "./request-form";
import { Alert } from "@/components/ui";
import { loadOpenForm } from "@/lib/open-requests/form";
import { getPublicData } from "@/lib/public";
import { Ink } from "@/components/ink";

export const metadata: Metadata = { title: "Request an interview" };
export const dynamic = "force-dynamic";

export default async function ApplyPage() {
  const [form, { support }] = await Promise.all([loadOpenForm(), getPublicData()]);
  return (
    <div className="card mx-3 my-6 rounded-[var(--radius-panel)] px-5 py-8 sm:mx-auto sm:my-10 sm:px-10 sm:py-10 max-w-2xl">
      {form ? (
        <RequestForm form={form} />
      ) : (
        <>
          <h1 className="text-[1.875rem] leading-tight sm:text-[2.25rem]"><Ink>Request an interview</Ink></h1>
          <div className="mt-8">
            <Alert tone="info" title="Interview requests aren't open right now.">
              {support ? <>Questions? Email <a href={`mailto:${support}`}>{support}</a>.</> : null}
            </Alert>
          </div>
        </>
      )}
    </div>
  );
}
