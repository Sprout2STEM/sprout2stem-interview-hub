# Implementation Checklist

Status as of 2026-12-06. Open to real applicants at https://sprout2stem-interview-hub.vercel.app (real-data mode), sending email through the Sprout2STEM Gmail account.

## Built and verified

| Area | What exists | How it was verified |
|---|---|---|
| Database security | Separate runtime roles with no RLS bypass, RLS forced on every table, column grants, definer workflow functions with pinned `search_path`, immutability triggers, launch gate, chapter isolation (migrations 0001–0008) | `npm test`: catalog and permission tests |
| Password sign-in | Email + password, 1-minute emailed code with resend, create account, forgot password, login challenge, lockout | Unit and database tests; e2e (wrong password, lockout, expired code + resend, reset, existing account) |
| Interview requests | Applicant requests after submitting; admin Interview requests page (approve invites to choose a time, decline with note); emails to the team notification addresses and the applicant | Database tests; e2e (request journey with team emails, approval) |
| Sign-in (earlier) | Email codes (HMAC, 10 min, 5 attempts, rate limits), sessions with idle and absolute timeouts, staff authenticator with recovery codes, confidentiality agreement, step-up for deletion, authenticator reset by President or Super Admin | Unit and database tests; e2e (wrong code refused, leaders blocked until verified, reset) |
| Public and age screen | Landing page, age screen (under-13 stores nothing), privacy notice | e2e (nothing stored, no cookie) |
| Applicant portal | Profile (+ guardian contact for 13–17, accommodations), guardian acknowledgment page, application with autosave and ranked departments, booking/reschedule/cancel, device check, waiting room, decision and offer response, messages, withdrawal, deletion request | e2e journey; manual browser checks |
| Interviewer workspace | Kit, independent scorecard with required evidence, amendments, private and panel notes, attendance, Meet link, waiting room with two-interviewer rule and logged override | Database tests; e2e with three separate browsers; manual browser checks |
| Scheduling | Availability, slot generation, panel picking without conflicts, workload, locations | Database tests; manual browser checks |
| Screening and applicants | Applicants table, filters, detail, reviews, stage changes, conflicts, CSV export with formula-injection guard | Database tests; manual browser checks |
| Deliberation and decisions | Side-by-side scorecards, disagreement flag, proposals, President finalizes with rationale, change history, scheduled or immediate release, offers with deadlines | Database tests; manual browser checks (finalize, schedule, release, accept offer) |
| Setup | Cycles (dates, tracks, form builder, approval), departments (add, rename, remove and restore; removal refused while applicants in a current round chose it), kits, rubrics and question bank | e2e (form editing; department rename, refused removal, remove and restore); manual browser checks |
| Reports | Funnel, departments, interviews, decisions, workload; aggregate CSV | Manual browser checks |
| Organization admin | Members and roles, evaluation access grants and break-glass, email outbox, data requests with deletion and tombstone download, activity log, system and usage, privacy and launch settings | Database tests; e2e; manual browser checks |
| Jobs | Release batches, decision emails, reminders, assignment emails, overdue scorecards with escalation, retention, email queue with caps and idempotency | Unit/database tests, `tests/unit/tick-auth.test.ts`; live: Vercel Schedules run every 30 minutes, a manual run succeeded, and the endpoint refuses callers without a secret (2026-12-06) |
| Email providers | Manual outbox (default), Resend (idempotency key), organization Gmail over SMTP (retries only when certainly unsent); reserved test domains never sent to with a real provider | `tests/unit/smtp.test.ts` against a local fake mail server, `tests/unit/reserved-addresses.test.ts`; live: a real verification code accepted by Gmail (2026-12-06) |
| Retention | Daily report; automatic deletion per rule, refused by the database until the adviser's approval is recorded, Super Admin only, drafts counted from the deadline, every run logged | `tests/db/retention.test.ts` |
| Key rotation | `FIELD_ENCRYPTION_KEY_PREVIOUS` read fallback and `npm run keys:rotate-field` (transactional, idempotent, refuses on unreadable values) | `tests/db/rotation.test.ts`, `tests/unit/field-key-transition.test.ts`; dry run on the dev database |
| GitHub workflows | CI (typecheck, lint, tests, build; browser tests on pull requests) and the job-runner schedule, actions pinned to exact versions, inactive until the repository is on GitHub | Build verified with no database reachable; tick endpoint verified |
| Adviser and owner paperwork | Adviser review packet with sign-off; message drafts for owner checks G1–G3 | — |
| Backups | age-encrypted logical backup by a read-only role; restore with checksum, migration-level check and tombstone re-scrub | `tests/db/backup.test.ts`: a real restore into a fresh database; live: daily scheduled backup of the hosted database, and a restore drill of it on 2026-12-06 (68 tables, row counts matched) |
| Demo removal | `npm run demo:remove`: removes every invented person and their data, keeps the setup, real accounts and the activity log, and turns the round into a draft; dry run by default; refuses in real-data mode | `tests/db/remove-demo.test.ts` (full seed → removal → checks); live: dry run, then applied (14 people, 6 applications) on 2026-12-06 |
| Meetings and recording | **Start meeting** (no slot) on Meetings; applicant joins from the portal; recording in the host's browser only after the applicant's consent, announced to everyone, saved as a download | `tests/db/meetings.test.ts`; e2e in Edge (start meeting, consent, admit, record, download a real file, audit trail) |
| Video calls in the Hub | Browser-to-browser video (WebRTC) for assigned interviewers in the room and the admitted applicant; setup messages through definer functions, deleted after a day; Meetings tab; Google Meet as backup | `tests/db/calls.test.ts` (who may join, direct messages, no direct table access, cleanup, in-person closed); e2e in Edge with fake cameras (panel connects, applicant refused before admission, three-way call after, leaving) |
| Content Security Policy | Nonce per request via `src/proxy.ts`, `'strict-dynamic'`, no unsafe sources in production, no third-party origins, SVG bars instead of inline styles | Unit tests; e2e (header and nonces, injected handlers blocked, no violations on 22 pages) |
| Accessibility | Atkinson Hyperlegible Next, visible focus, skip link, labelled forms, keyboard-scrollable tables | e2e: axe WCAG 2.2 A/AA rules on 33 pages |
| Responsive layout | Phone and tablet layouts, staff menu on small screens | e2e at Pixel 7, iPhone 13 (WebKit) and 768 px tablet sizes |
| Docs | Architecture, Security, Database, Deployment, Operations runbook, Handover, Known limitations, Free-tier register | — |

Latest results (2026-12-06): `npm test` 97/97. `npm run test:e2e` 53/53 in one full run (Edge, WebKit, phone, iPhone, tablet), after fixing a race in the WebKit forgot-password test and adding the department editor test. Production mode passed 24/24 on 2026-12-05. `npm run lint` 0 problems, `npm run typecheck` clean, and the Vercel production build succeeds.

## Not built

See `docs/KNOWN_LIMITATIONS.md`: a video relay (TURN) server, delivery tracking, per-department panel sizes, chapter switcher.

## Blocked on people

See the blocker list in `docs/HANDOVER.md`: adult adviser review, Vercel written confirmation, account creation and ownership (GitHub, Bitwarden, Supabase), Meet guest test, and optional Daily or LiveKit confirmation.
