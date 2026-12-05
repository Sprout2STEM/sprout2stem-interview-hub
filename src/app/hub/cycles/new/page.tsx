import type { Metadata } from "next";
import { createCycleAction } from "../actions";
import { CycleFields } from "../cycle-fields";
import { ActionForm } from "@/components/action-form";
import { PageHeader } from "@/components/ui";
import { requireStaff } from "@/lib/auth/viewer";

export const metadata: Metadata = { title: "New cycle" };

export default async function NewCyclePage() {
  await requireStaff({ roles: ["president", "coordinator"] });
  return (
    <div className="max-w-4xl">
      <PageHeader title="New recruitment cycle" back={{ href: "/hub/cycles", label: "Cycles" }} description="You'll add departments and the application form next. The President approves the cycle before it opens." />
      <ActionForm action={createCycleAction} submitLabel="Create cycle"><CycleFields /></ActionForm>
    </div>
  );
}
