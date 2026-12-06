import { NextResponse } from "next/server";
import { z } from "zod";
import { getViewer, hasRole, twoStepSatisfied } from "@/lib/auth/viewer";
import { withStaff } from "@/lib/db/context";
import { toCsv } from "@/lib/staff/applicants";
import { cycleReport } from "@/lib/staff/reports";

/** Aggregate report CSV (counts only — no personal information). */
export async function GET(request: Request) {
  const viewer = await getViewer();
  if (!viewer?.staff || !hasRole(viewer, "president", "coordinator", "department_lead") || !twoStepSatisfied(viewer)
      || !viewer.staff.confidentialityAcknowledged) {
    return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  }
  const cycle = z.uuid().safeParse(new URL(request.url).searchParams.get("cycle"));
  if (!cycle.success) return NextResponse.json({ error: "Choose a cycle" }, { status: 400 });
  const r = await withStaff(viewer.userId, async (tx) => {
    await tx`select hub.audit('export.report_csv', 'cycle', ${cycle.data})`;
    return cycleReport(tx, cycle.data);
  });
  const csv = toCsv([
    ["Section", "Item", "Value", "Extra"],
    ...r.funnel.map((f) => ["Funnel", f.step, f.n, ""]),
    ...r.byDepartment.map((d) => ["Department", d.department, d.first_choice, `any choice: ${d.any_choice}`]),
    ...r.interviews.map((i) => ["Interviews", i.status, i.n, ""]),
    ["Interviews", "scorecards outstanding", r.outstanding, ""],
    ...r.decisions.map((d) => ["Decisions", d.outcome, d.total, `released: ${d.released}`]),
    ...r.workload.map((w) => ["Workload", w.name, w.assigned, `completed: ${w.completed}; submitted: ${w.submitted}`]),
  ]);
  return new NextResponse(csv, {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="recruitment-report.csv"`, "Cache-Control": "no-store" },
  });
}
