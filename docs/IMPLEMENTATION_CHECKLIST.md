# Implementation Checklist

Status as of 2026-12-05. Synthetic data only. Nothing deployed and no external accounts created.

## Built and verified

| Area | What exists | How it was verified |
|---|---|---|
| Database security | Separate runtime roles with no RLS bypass, RLS forced on every table, column grants, definer workflow functions with pinned `search_path`, immutability triggers, launch gate, chapter isolation (migrations 0001–0008) | `npm test`: catalog and permission tests |
| Sign-in | Email codes (HMAC, 10 min, 5 attempts, rate limits), sessions with idle and absolute timeouts, staff authenticator with recovery codes, confidentiality agreement, step-up for deletion, authenticator reset by President or Super Admin | Unit and database tests; e2e (wrong code refused, leaders blocked until verified, reset) |
| Public and age screen | Landing page, age screen (under-13 stores nothing), privacy notice | e2e (nothing stored, no cookie) |
| Applicant portal | Profile (+ guardian contact for 13–17, accommodations), guardian acknowledgment page, application with autosave and ranked departments, booking/reschedule/cancel, device check, waiting room, decision and offer response, messages, withdrawal, deletion request | e2e journey; manual browser checks |
| Interviewer workspace | Kit, independent scorecard with required evidence, amendments, private and panel notes, attendance, Meet link, waiting room with two-interviewer rule and logged override | Database tests; e2e with three separate browsers; manual browser checks |
| Scheduling | Availability, slot generation, panel picking without conflicts, workload, locations | Database tests; manual browser checks |
| Screening and applicants | Applicants table, filters, detail, reviews, stage changes, conflicts, CSV export with formula-injection guard | Database tests; manual browser checks |
| Deliberation and decisions | Side-by-side scorecards, disagreement flag, proposals, President finalizes with rationale, change history, scheduled or immediate release, offers with deadlines | Database tests; manual browser checks (finalize, schedule, release, accept offer) |
| Setup | Cycles (dates, tracks, form builder, approval), kits, rubrics and question bank | Manual browser checks |
| Reports | Funnel, departments, interviews, decisions, workload; aggregate CSV | Manual browser checks |
| Organization admin | Members and roles, evaluation access grants and break-glass, email outbox, data requests with deletion and tombstone download, activity log, system and usage, privacy and launch settings | Database tests; e2e; manual browser checks |
| Jobs | Release batches, decision emails, reminders, assignment emails, overdue scorecards with escalation, report-only retention, email queue with caps and idempotency | Unit/database tests; manual run |
| Backups | age-encrypted logical backup by a read-only role; restore with checksum, migration-level check and tombstone re-scrub | `tests/db/backup.test.ts`: a real restore into a fresh database |
| Content Security Policy | Nonce per request via `src/proxy.ts`, `'strict-dynamic'`, no unsafe sources in production, no third-party origins, SVG bars instead of inline styles | Unit tests; e2e (header and nonces, injected handlers blocked, no violations on 22 pages) |
| Accessibility | Atkinson Hyperlegible Next, visible focus, skip link, labelled forms, keyboard-scrollable tables | e2e: axe WCAG 2.2 A/AA rules on 33 pages |
| Responsive layout | Phone and tablet layouts, staff menu on small screens | e2e at Pixel 7 and 768 px tablet sizes |
| Docs | Architecture, Security, Database, Deployment, Operations runbook, Handover, Known limitations, Free-tier register | — |

Latest results: `npm test` 61/61, `npm run test:e2e` 21/21, `npm run lint` 0 problems, `npm run typecheck` clean, `npm run build` succeeds.

## Not built

See `docs/KNOWN_LIMITATIONS.md`: embedded video, Gmail fallback, delivery tracking, key rotation, per-department panel sizes, chapter switcher, production job scheduling.

## Blocked on people

See the blocker list in `docs/HANDOVER.md`: adult adviser review, Vercel written confirmation, domain DNS and a no-card email provider, account creation and ownership (GitHub, Bitwarden, Supabase), Meet guest test, optional Daily or LiveKit confirmation, and the job scheduler decision.
