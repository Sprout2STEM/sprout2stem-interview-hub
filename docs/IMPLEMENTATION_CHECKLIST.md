# Implementation checklist

Status as of 2026-12-04. Synthetic data only. Nothing deployed, no external accounts created.

## Done (built and exercised)
- Database: roles with no RLS bypass for runtime connections, forced RLS on every table, guarded workflow functions. 51 catalog/permission tests pass (`npm test`).
- Local stack: `npm run dev` (embedded PostgreSQL 17, migrations, synthetic seed, Next.js, job tick each minute).
- Sign-in: email codes (dev codes shown on screen), sessions, rate limits; staff authenticator two-step sign-in and recovery codes; confidentiality agreement.
- Applicant portal: landing, age screen (stores nothing under 13), profile, draft privacy notices, guardian request + public acknowledgment page, application with autosave/ranking/submission (verified in browser), interview booking/reschedule/cancel, device check, waiting room, decision + offer response, messages, withdrawal, deletion request.
- Staff hub: home, applicants table/detail/CSV export, reviews, stage changes, conflicts, interviewer workspace (kit, independent scorecard, amendments, notes, waiting room with two-interviewer rule + logged override, in-person check-in, Meet link), scheduling (availability, slot generation, workload, locations), deliberation, decisions and scheduled release, cycle list/new/actions (form builder actions written).
- Jobs: reminders, overdue scorecards, decision emails, retention report (report-only), email queue with daily/monthly caps and idempotency.
- `docs/FREE_TIER_REGISTER.md`.

## Not finished
- `/hub/cycles/[id]` page (settings, tracks, form builder UI) — actions exist in `src/app/hub/cycles/actions.ts`; creating a cycle currently redirects to a missing page.
- `/hub/materials` (kits and rubrics editor), `/hub/analytics`, `/hub/organization/*` (members and roles, outbox, deletion requests with `hub.execute_deletion`, activity log, system/usage report, privacy and launch settings).
- Browser testing of staff pages added after the last browser session; lint and production build not yet run.
- Backup/restore scripts (`backup:keygen/create/restore`) and the restore-with-tombstones test.
- Playwright end-to-end, mobile/tablet and accessibility tests.
- Docs: ARCHITECTURE, SECURITY, DATABASE, DEPLOYMENT, OPERATIONS_RUNBOOK, HANDOVER, KNOWN_LIMITATIONS.

## Blocked on people (not code)
- Adult adviser review of privacy notices, guardian process, retention (required before real data).
- Vercel written confirmation of Hobby eligibility; Daily written billing confirmation or LiveKit production terms; domain DNS access for email.
