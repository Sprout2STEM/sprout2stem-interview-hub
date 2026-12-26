# Architecture

The Sprout2STEM Interview Hub is one Next.js application backed by one PostgreSQL database. There are no other servers, queues, video services or paid add-ons. Everything that would cost money is either replaced by something built in (email outbox, rate limiting, job runner, backups) or kept outside the Hub (Google Meet).

## The pieces

| Piece | What it is | Where |
|---|---|---|
| Web app | Next.js 16.5 (App Router, server components, server actions), React 19, TypeScript, Tailwind CSS 4 | `src/app`, `src/components`, `src/lib` |
| Database | PostgreSQL 17. Locally an embedded server (`embedded-postgres`, no Docker, no account). In production any PostgreSQL 15+ that allows custom roles and row-level security | `db/migrations` |
| Job runner | One function, `runTick`, called every few minutes | `src/lib/jobs/tick.ts` |
| Email | A queue table plus a provider switch: `manual` (default, no service), `smtp` (the organization's own Gmail; used by the live site) or `resend` (off until the owner checks its terms) | `src/lib/email` |
| Video | Google Meet links created by interviewers, gated by the Hub's waiting room | `src/app/api/room`, `hub.admit_applicant` |
| Backups | Encrypted (age X25519) logical backups made by a read-only role | `scripts/backup-*.ts`, `scripts/lib/backup-lib.ts` |
| Scripts | Local database, migrations, synthetic seed, jobs, backups, test server | `scripts/` |

## Route map

| Area | Path | Who |
|---|---|---|
| Public | `/`, `/apply` (age question, then the request form), `/apply/not-eligible`, `/apply/thanks`, `/privacy` | Anyone |
| Admin | `/admin` (first-time setup, sign-in, or the request list), `/admin/forgot`, `/admin/requests/[id]`, `/admin/settings`, `/admin/times` (interview times) (all in the `(main)` group, with the admin header), `/admin/calls/[id]` (full-screen interview call) | Whoever has the admin password |
| Interview call | `/call/[id]/[key]` (the applicant's invite link), `/call/[id]/team/[key]` (a team link for other team members) | Whoever has the link; both wait to be let in |
| Booking | `/book/[id]/[key]` (the applicant's booking page) | Whoever has the link |
| API | `/api/health`, `/api/call/[id]` (call setup messages; person id + secret in headers), `/api/internal/tick` (job runner, bearer secret) | As named |

Since 2026-12-11 there are no accounts. The old addresses (`/sign-in`, `/sign-up`, `/forgot-password`, `/start`, `/portal/*`, `/guardian/*`) redirect to `/apply`, and `/hub/*` to `/admin` (`next.config.ts`).

**Open requests.** `/apply` runs as `hub_applicant_rt` with no identity (like the other public pages). `hub.submit_open_request` re-checks every field and answer against the open round's published form, stores the label of each question with its answer, and ignores a second copy of the same form (`submission_key`). The action then queues one email per team address (the `ADMIN_EMAIL`/`SMTP_USER` Gmail plus `notification_emails`) and sends it right after the response.

**Admin.** The password's scrypt hash is in `hub_auth.admin_password` (one row) and sessions in `hub_auth.admin_sessions` (token hash only; 30 days; cookie `__Host-hub_admin`). `hub.admin_list_requests`, `hub.admin_get_request`, `hub.admin_set_handled` and `hub.admin_delete_request` take the session's token hash and refuse unless it is a live session, so the database itself refuses a request without a signed-in admin. Setting or resetting the password needs a code emailed to the Sprout2STEM Gmail (code purpose `admin_setup`, 10 minutes).

**Interview calls.** A call (`hub.open_calls`) belongs to one open request. Browsers connect directly (WebRTC, a mesh of at most 4, Google's public STUN servers, no relay server); `/api/call/[id]` passes short setup messages (`hub.open_call_signals`, deleted after a day by the job runner). Each person (`hub.open_call_people`) has a random secret stored as an HMAC and sent with every message; `hub.call_me`, `hub.call_send` and `hub.call_fetch` check it. Team functions (`hub.admin_start_call`, `admin_join_call`, `admin_admit`, `admin_end_call`, `admin_set_backup`, `admin_call_info`) check the admin session. The applicant's link is `/call/<callId>/<key>` where key = HMAC(SESSION_PEPPER, call id); the database keeps a hash of the key and checks it (`hub.call_invite_info`, `hub.applicant_ask_to_join`). A waiting applicant only ever receives "admitted", "denied" or "ended". **Team links** (migration 0020): inside a call an admin can make a link for other team members, `/call/<callId>/team/<key>` with key = HMAC(SESSION_PEPPER, call id and `open_calls.team_link_version`); the database keeps a hash (`team_invite_hash`). `hub.admin_new_team_link` makes version + 1 (so the old link stops at once, and two admins at the same moment can't both win), `hub.team_invite_info` and `hub.team_ask_to_join` check the hash, and the person joins as kind `guest`, always waiting until `hub.admin_admit` (admin session) lets them in. Guests have no team tools and, because `hub.call_me` shows the waiting list only to kind `team`, never see who is waiting. **Chat** (migration 0021) is a `chat` signal: `hub.call_send` takes it from admitted people only, trims it, refuses blank, over 500 characters, a `to` person, or more than 20 a minute; `hub.call_fetch` hands it to admitted people from when they joined; `prune_call_signals` deletes it a day later. In the browser `CallSession.sendChat`/`onChat` carry it and `splitLinks` (`src/lib/call/chat.ts`) links http(s) only. The call screens (`src/components/call/`) use the site's tokens through `.call-*` classes in `globals.css`. Client: `src/lib/call/session.ts` (connections), `src/components/call/` (the Meet-style screens).

**Interview booking.** `hub.booking_slots` holds the team's open times (one booking each; `request_id` unique). The booking page's key is HMAC(SESSION_PEPPER, "booking:" + request id); the request stores only its hash (`booking_hash`, set right after the request is stored, or by the team's **Send booking link**). `hub.book_slot` locks the slot row, frees the request's previous slot, and sets `starts_at`/`ends_at` on the request's open call (creating it if needed); `hub.cancel_booking` and `hub.admin_cancel_booking` free the slot and end that call. `hub.applicant_ask_to_join` refuses earlier than 10 minutes before `starts_at`. The job runner sends reminders through `hub.due_interview_reminders`/`hub.mark_reminded`. Times are stored as instants and shown in `hub.chapters.timezone`.

**Scorecards and decisions (since 2026-12-12).** A request's rubric and interview kit are its track's (`tracks.rubric_id`, `tracks.kit_id`), read through `hub.admin_request_rubric` and `hub.admin_request_kit`. `hub.open_scorecards` (one per request and lower-cased interviewer name, unique index) holds the recommendation and summary; `hub.open_criterion_scores` a level 1–4 and a note per criterion. `hub.admin_save_scorecard` upserts by name, checks every score belongs to the rubric, and on submit requires every criterion and a recommendation. `hub.open_decisions` holds one outcome per request; `hub.admin_decide` refuses until `cycles.min_interviewers` scorecards are submitted, refuses a second decision, and marks the request handled, after which saving or removing scorecards is refused. The server action records the decision and queues its emails in one transaction (idempotency key `decision:<request>`). The emails come from `src/lib/decisions/emails.ts`, a pure module the preview uses too, so the team sees exactly what is sent. `hub.admin_request_progress` feeds the list's Scores and Decision columns. All of it needs a valid admin session; deleting a request cascades to its scorecards and decision.

The rest of this document describes the database and workflows from before 2026-12-11. The tables, roles and functions are all still in the database.

## How a request reaches the data

```
browser ──► src/proxy.ts: per-request nonce and Content-Security-Policy header (pages)
          ──► Next.js server component / server action / route handler
              │  1. getViewer(): session cookie → hub_auth.sessions (token hash only)
              │  2. requireStaff({roles}) / requireApplicant(): redirect if not allowed
              ▼
         withApplicant / withStaff / withJobs   (src/lib/db/context.ts)
              │  opens a transaction on that role's own connection pool and sets
              │  app.user_id, app.chapter_id, app.actor_kind for this transaction only
              ▼
         PostgreSQL ── row-level security on every table (forced, even for the owner)
                    ── column grants (e.g. applicants can't read applications.stage)
                    ── SECURITY DEFINER workflow functions re-check identity and role
                    ── triggers: immutability, launch gate, conflict checks, audit
```

The checks in the app (step 2) are for good error messages. The database enforces the same rules again, so a bug in a page can't leak another applicant's data. There are four runtime login roles, each with its own connection string:

| Role | Used for | Can read |
|---|---|---|
| `hub_auth_rt` | Sign-in codes, sessions, authenticator factors, rate limits | `hub_auth` schema only |
| `hub_applicant_rt` | Every applicant request | The applicant's own rows, through policies |
| `hub_staff_rt` | Every staff request | What the staff member's roles, assignments and grants allow |
| `hub_jobs_rt` | The job runner | Queues, schedules and statuses; never scores, evidence or notes |

None of them can bypass row-level security. The admin connection (`DATABASE_URL_ADMIN`) is used only by migration, seed and restore scripts and must never be configured in the hosting environment. The backup role (`hub_backup_ro`) can read everything but write nothing, and only the backup script uses it.

## Main workflows

- **Account:** age screen (under-13 stores nothing) → create an account (email, password, confirm) → 1-minute emailed code → profile. Sign-in is email + password → 1-minute code (resend when expired); Forgot password is code → new password.
- **Application:** profile (+ parent or guardian contact for 13–17) → application with autosave and ranked departments → `hub.submit_application`. Form versions are frozen once published; answers are tied to the version.
- **Screening and scheduling:** reviews and stage changes (`hub.set_stage`), conflict declarations, availability, `hub.generate_slots`, `hub.pick_panel` (two interviewers, conflicts excluded), applicant booking through `hub.book_interview` / `hub.reschedule_interview` / `hub.cancel_interview`.
- **Interview:** device check (runs in the browser; only pass/fail is saved), waiting room with presence heartbeats, admission by `hub.admit_applicant`, which refuses unless two assigned interviewers have sent a heartbeat in the last 45 seconds or an override with a written reason is logged and the President notified (`hub.override_admission`). The applicant receives the Meet link only after admission (`hub.applicant_meeting_link`).
- **Interview request:** after submitting, the applicant requests an interview (availability, format, notes) → `hub.request_interview` → the request appears under Interview requests in the admin portal, in-app notifications go to the President and coordinator, and an email goes to each team notification address (and a confirmation to the applicant), sent right after the response. Approving (`hub.decide_interview_request`) moves the application to the interview stage and emails the applicant to choose a time; declining emails them the note.
- **Scoring:** each interviewer scores alone (`hub.start_scorecard`, `hub.submit_scorecard`); evidence is required for every score; panel scorecards and panel notes stay hidden until the viewer has submitted their own; submitted scorecards change only by recorded amendment (`hub.amend_scorecard`).
- **Deliberation and decisions:** department leads propose, the President finalizes (`hub.finalize_decision`) with a written rationale; later changes go through `hub.change_decision` and keep history. Decisions are released together by a scheduled batch (`hub.schedule_release`, `hub.release_due_batches`) or "Release now". Accepted applicants get an offer with a response deadline (`hub.respond_offer`).
- **Privacy:** consent records per notice version, guardian acknowledgment page (it records a name; it does not verify guardianship), deletion requests executed by `hub.execute_deletion` (data removed, activity log pseudonymized, tombstone kept so restores re-delete), retention: a daily report, plus automatic deletion for rules a Super Admin switched on after the adult adviser's approval was recorded (`hub.enforce_retention`).

## Job runner

`runTick` (`src/lib/jobs/tick.ts`) performs, in order: release due decision batches, queue decision emails, interview reminders, assignment emails, overdue-scorecard reminders and escalation, daily retention (deletion for active rules, then the report), and the email queue. Every job is idempotent; emails carry idempotency keys, so a retry can never send a second copy. It runs:

- every minute inside `npm run dev`;
- on demand with `npm run jobs:tick` or the "Run jobs now" button (Organization → System and usage);
- in production, every 30 minutes by Vercel Schedules (`jobs-tick` in `vercel.json`), which calls `POST /api/internal/tick` with `Authorization: Bearer $CRON_SECRET`; any other scheduler can use `Bearer $JOBS_TICK_SECRET` (see `docs/DEPLOYMENT.md`).

## Email

Messages are written to `hub.outbound_emails` with a priority (0 sign-in codes, 1 interview logistics and guardian emails, 2 decision notices, 3 staff assignment and overdue reminders), an idempotency key and a status. The sender respects the Hub's own caps (90 per day, 2,700 per month by default); the last 30 messages of each day are held back for sign-in codes. With `EMAIL_PROVIDER=manual`, messages wait in **Organization → Email outbox** for a coordinator to send by hand and mark as sent. With `EMAIL_PROVIDER=smtp` it sends through the organization's own Google account; SMTP has no idempotency key, so a send is retried only when the server certainly didn't take the message. A message is only marked `sent` when the provider accepts it (Resend, SMTP) or a person confirms it (manual); the Hub never claims delivery. With a real provider, addresses on domains reserved for testing (`.test`, `.example`, `.invalid`, `.localhost`, example.com/.net/.org, which includes the invented `@demo.sprout2stem.test` accounts) are never sent to; those messages are marked `cancelled` with the reason (`isReservedAddress` in `src/lib/email/provider.ts`).

Sign-in codes are never stored in plain text, so they can't go through the manual outbox. In development they are shown on screen (`APP_ENV=development`, `EMAIL_PROVIDER=manual`, `DEV_SHOW_SIGNIN_CODES=true`); on the hosted demonstration only for invented `@demo.sprout2stem.test` addresses. **Real addresses need a working email provider**; with `manual`, the page says the email couldn't be sent.

## Applying with an application password (since 2026-12-09)

The President or coordinator generates a password for one department in **Recruitment → Application access** and sends the applicant the link (`/apply`) and the password; the page writes the message for them. Passwords are 12 characters from an alphabet without look-alikes (31^12, about 2^59 possibilities); only a SHA-256 hash is stored and the password is shown once. On `/apply` (rate-limited) the applicant enters it; `hub.invite_status` checks it without using it, and a 2-hour httpOnly cookie remembers the hash while they create an account (age screen first, as always) or sign in. `/apply/continue` then calls `hub.redeem_invite`, which creates their application for that department (or moves a draft to it) and records who used the password. The department can't be changed afterwards. A password works for one person, can expire (7, 14 or 30 days, or until applications close), can be turned off, and by default stops once its application is submitted. While **Who can apply** is set to passwords only (the default), the public button becomes "I have an application password" and the database refuses any other way to start an application. Submitting emails the team's notification addresses with the name, Applicant ID, grade, department and a link.

**Application responses** (`/hub/responses`) shows every application by department, each opening to the full answers; viewing is logged. Interview pages show the applicant's answers (the shared questions and that department's section) above the interview kit, next to the call. Applicants and responses show an Applicant ID and one interview status: Not scheduled, Scheduled, Interviewed, Missed interview, or the decision (Accepted, Rejected, Waitlisted), which still comes from Deliberation and Decisions.

## Video

**Meetings (since 2026-12-09):** the President or coordinator can start an interview with an applicant right away from **Meetings** (`hub.start_meeting`, migration 0012). This creates a normal online interview with them as the interviewer and emails the applicant, who joins from **Join your interview now** in their portal, so no slot is needed. Recording: see SECURITY.md.

Online interviews run in the Hub's own video call (since 2026-12-06): `src/components/video-call.tsx`. Browsers send audio and video straight to each other (WebRTC, a mesh of up to four people) and find a route with Google's public STUN servers. The Hub only relays the small setup messages through `/api/call/[id]` → `hub.call_send` / `hub.call_fetch` (migration 0011). The database allows only the interview's assigned interviewers while they are in its waiting room, and the applicant once admitted, so the two-interviewer rule still decides when the applicant can join. Setup messages are deleted after a day. There is no media server and no recording. There is no TURN relay either (none is free without an account), so a network that blocks direct connections can't connect. After 25 seconds the call points to the interview's Google Meet link, which stays available as a backup (stored encrypted). Staff reach meetings from **Meetings**; applicants from **Interview & meeting**.

## Design system

The Hub looks like Sprout2STEM's main website (since 2026-12-24, from Aakshat Hariharan's issues 1 and 2 on the Hub's repository): pixel sky and sea, navy blocks with a hard shadow, leaf-green buttons, square corners. Shapes and colours come from that site under its MIT licence (`THIRD_PARTY_NOTICES.md`).

- **Tokens** are in the `@theme` block of `src/app/globals.css`: `paper` (sea), `surface`/`sunken`/`raised` (navy blocks), `ink` in three steps, `leaf` (main action, success), `sun` (selected, focus ring, "you are here"), `coral`, `danger`. Text is Atkinson Hyperlegible; headings and buttons are Pixelify Sans. Both are bundled by `next/font`, so no visitor's browser contacts Google.
- **Dates, times and people's names are never in the pixel font**, because its digits and letters are easy to misread.
- **Shapes** are inline SVG in `src/components/sea/`: `shapes.tsx` (clouds, boat, fish, waves, weed, shore, seabed), `pixel-icon.tsx` (step and department pictures, chosen by `departmentPicture(name)`) and `hero.tsx` (the home page's scene). There are no picture files to download.
- **Movement: the living sea** (2026-12-25, owner's request). Behind every page the sea is a physics simulation, and the page takes part in it. One loop runs it all (`src/components/sea/engine.ts`, mounted once in the root layout by `living-sea.tsx`); the sums are pure functions in `src/lib/sea/`, tested without a browser in `tests/unit/living-sea.test.ts`:
  - `ripple.ts`: the water, a wave equation on a grid. Waves bounce off the page's blocks and bend the sunlight; `waterline.ts`: the surface under the sky, and the boat floating on it; `bodies.ts`: blocks (`.card`, `.cream-panel`, `.ticket`, `[data-solid]`) rocking on springs and coming back to exactly where they were; `life.ts`: fish, bubbles, specks, the robot sub, the jellyfish; `rope.ts`: seaweed and tentacles; `burst.ts`: bubbles off buttons, and clover confetti for anything marked `data-moment="celebrate"`.
  - **Rules it keeps:** nothing is downloaded for it; it stops itself 45 seconds after the last touch, in a hidden tab, and during a call (`data-sea-off`); it draws less by itself on a slow computer (`data-sea-tier` on `<html>`, 3 to 1), and holds still for the rest of the visit on one that can't show even that smoothly, unless the person turns it on; a form holds still while someone types in it; blocks with forms or tables never turn; the sea fades out behind words that sit straight on the water; canvases never take clicks.
  - **Turning it off:** a device that asks for reduced motion gets no motion at all (the still drawings show instead). Anyone else can use the pause button in the corner of the sky; the choice is kept in that browser's `localStorage` (`hub-motion`).
  - In calls, tiles spring to their new place, reactions float up and bump into each other, and the corner video can be dragged (`src/components/call/call-physics.tsx`, sums in `src/lib/call/motion.ts`).
- **Styles are classes only**, never inline `style=` attributes, so the strict Content Security Policy holds. A print block switches to plain white with black ink.
- `tests/e2e/look.spec.ts` pins it: the home page stays short, nothing is cut off at 390, 768, 1366 and 2560 pixels or at 200% and 400% zoom, and the page works from the keyboard. `tests/e2e/sea.spec.ts` pins the movement: reduced motion and the pause button stop it on every kind of page, forms hold still, words on the water keep 4.5:1 contrast with a wave going past, and it sleeps when left alone. `a11y.spec.ts` runs axe on every kind of page.
- Every page in synthetic-data mode shows a banner saying the Hub isn't open to real applicants yet.

## Tests

- `npm test`: Vitest against a real, temporary PostgreSQL 17 with all migrations applied. Covers the security catalog (RLS forced everywhere, no bypass roles, pinned `search_path`), applicant isolation, independent scoring, staff scoping and chapter isolation, decisions, the two-interviewer rule, integrity triggers, the launch gate, and a real encrypted backup → restore with tombstone re-scrub.
- `npm run test:e2e`: Playwright against a production build with its own seeded database: applicant journey, under-13 path, guardian requirement, staff sign-in with authenticator, role restrictions, the waiting room with three separate browsers, scorecard independence, automated accessibility checks (axe, WCAG 2.2 A/AA), the Content Security Policy (nonces, blocked injection, no violations) and phone/tablet layouts. Runs in Edge and WebKit (Safari's engine), plus Firefox where Windows allows it (CI).
- `.github/workflows/ci.yml`: the same checks on GitHub once the repository is pushed (browser tests on pull requests).
