import { NextResponse } from "next/server";
import { getViewer, hasRole, twoStepSatisfied } from "@/lib/auth/viewer";
import { withStaff } from "@/lib/db/context";
import { listApplicants, STAGE_LABEL, toCsv } from "@/lib/staff/applicants";
import { applicantId, interviewStatus } from "@/lib/applicant-id";

/**
 * CSV export of permitted applicant fields. Never includes scores, notes, reviews, guardian
 * details or accommodation details. Every export is recorded in the activity log.
 */
export async function GET(request: Request) {
  const viewer = await getViewer();
  if (!viewer?.staff || !hasRole(viewer, "president", "coordinator", "department_lead")) {
    return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  }
  if (!twoStepSatisfied(viewer)) return NextResponse.json({ error: "Two-step sign-in required" }, { status: 403 });
  if (!viewer.staff.confidentialityAcknowledged) return NextResponse.json({ error: "Accept the confidentiality agreement first" }, { status: 403 });
  const sp = new URL(request.url).searchParams;
  const csv = await withStaff(viewer.userId, async (tx) => {
    const cycles = await tx<{ id: string }[]>`select id from hub.cycles where chapter_id = hub.chapter() order by created_at desc`;
    const rows = await listApplicants(tx, {
      cycleId: sp.get("cycle") ?? cycles[0]?.id, q: sp.get("q") ?? undefined, department: sp.get("department") ?? undefined,
      stage: sp.get("stage") ?? undefined, status: sp.get("status") ?? "submitted",
    });
    await tx`select hub.audit('export.applicants_csv', 'cycle', ${sp.get("cycle") ?? cycles[0]?.id ?? null}, ${tx.json({ rows: rows.length })})`;
    return toCsv([
      ["Applicant ID", "First name", "Last name", "Preferred name", "Grade", "Email", "Departments (in order)", "Stage", "Interview status", "Interview date", "Status", "Submitted", "Decision"],
      ...rows.map((r) => [applicantId(r.applicant_number), r.first_name, r.last_name, r.preferred_name, r.grade_level, r.contact_email, r.departments.join(" > "),
        STAGE_LABEL[r.stage], interviewStatus(r.interview_status, r.decision), r.interview_at?.toISOString() ?? "", r.status, r.submitted_at?.toISOString() ?? "", r.decision ?? ""]),
    ]);
  });
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="applicants-${new Date().toISOString().slice(0, 10)}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
