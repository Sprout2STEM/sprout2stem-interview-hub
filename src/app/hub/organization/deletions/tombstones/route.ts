import { NextResponse } from "next/server";
import { getViewer, hasRole, twoStepSatisfied } from "@/lib/auth/viewer";
import { withStaff } from "@/lib/db/context";

/**
 * Deletion tombstones as plain text, one hash per line. They are one-way hashes with no personal
 * data. Keep the file with the backups: `npm run backup:restore -- <backup> <key> tombstones.txt`
 * re-deletes everyone listed, including people deleted after the backup was taken.
 */
export async function GET() {
  const viewer = await getViewer();
  if (!viewer?.staff || !hasRole(viewer, "president", "super_admin") || !twoStepSatisfied(viewer)
      || !viewer.staff.confidentialityAcknowledged) {
    return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  }
  const rows = await withStaff(viewer.userId, (tx) => tx<{ subject_hash: string }[]>`select subject_hash from hub.list_tombstones()`);
  const stamp = new Date().toISOString().slice(0, 10);
  return new NextResponse(rows.map((r) => r.subject_hash).join("\n") + (rows.length ? "\n" : ""), {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Content-Disposition": `attachment; filename="hub-tombstones-${stamp}.txt"`,
      "Cache-Control": "no-store",
    },
  });
}
