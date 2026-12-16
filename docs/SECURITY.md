# Security

This document describes the protections the Interview Hub has, how each one is tested, and what is **not** covered. It does not claim the system is secure. It records which authorization tests actually ran and passed (see "Evidence" at the end), plus the gaps that remain.

## Threats we design for

1. One applicant seeing another applicant's information.
2. An applicant seeing internal stages, scores, notes, or a decision before release.
3. An interviewer seeing applicants they aren't assigned to, or seeing colleagues' scores before submitting their own (anchoring).
4. A staff member quietly changing a submitted score or a final decision.
5. A staff member granting themselves more access.
6. Stolen or guessed sign-in codes, stolen sessions, and automated abuse of the sign-in form.
7. Secrets or applicant data leaking through the browser, logs, the repository, exports or backups.
8. Real personal data entering the system before an adult adviser has approved the privacy process.

## Layers

### 1. Database (the real boundary)

- **Separate login roles per audience.** `hub_auth_rt`, `hub_applicant_rt`, `hub_staff_rt` and `hub_jobs_rt` are `NOBYPASSRLS`, not superusers, can't create roles, own no tables, and inherit no privileged role. Table owner `hub_owner` and function owner `hub_definer` can't log in.
- **Row-level security is enabled and FORCED on every table** in `hub` and `hub_auth`, so even the owner is filtered. Policies are per role. If no identity is set, helper functions return NULL and policies deny (fail closed).
- **Column grants.** For example, the applicant role can't select `applications.stage` (internal pipeline stage) and has no privileges at all on evaluation tables.
- **Per-transaction identity.** `app.user_id`, `app.chapter_id` and `app.actor_kind` are set with `set_config(..., true)`, which lasts for one transaction only, so a pooled connection never carries one user's identity into another request.
- **Workflow functions.** State changes that matter (submit, book, admit, score, finalize, release, grant access, delete) go through `SECURITY DEFINER` functions with a pinned `search_path`, none granted to `PUBLIC`. Each re-checks who is calling and whether their role allows it.
- **Immutability triggers.** Submitted scorecards and their scores can't be edited, only amended with a reason. Decisions, rationales, decision changes and the activity log change only through definer functions. Direct deletion is refused even for the table owner; cascades from an authorized deletion are allowed.
- **Open-request scorecards and decisions (migration 0018).** `hub.open_scorecards`, `hub.open_criterion_scores` and `hub.open_decisions` have RLS forced and no runtime-role privileges (the catalog test lists them with the other evaluation tables). They're reached only through admin definer functions that check the admin session first. Interviewers are identified by the name they type, because the admin area has one shared password: anyone with that password can read and change scores until a decision is sent. After that, scorecards are locked and the decision can't be changed.
- **Chapter isolation.** Every chapter-owned table carries `chapter_id` with composite foreign keys `(chapter_id, id)`, so rows can't reference another chapter's rows.
- **Application passwords.** Only a SHA-256 hash of each password is stored (`hub.application_invites`, RLS forced, no applicant access to the table). Applicants check and use a password only through `hub.invite_status` and `hub.redeem_invite`, which refuse expired, turned-off and already-used passwords; checking is limited to 10 tries per client per 15 minutes, against about 2^59 possible passwords. While passwords are required, the insert policy on `hub.applications` refuses any other way to start one, and an invoker trigger keeps a password's department from being changed by the applicant.
- **Launch gate.** A trigger refuses to open a cycle unless the President approved it and the Hub is either in synthetic-data mode or an adult adviser's approval has been recorded.

### 2. Application

- `requireStaff({ roles })` and `requireApplicant()` guard every page and action and give clear redirects. The database enforces the same rules again.
- Applicant code can't import staff data-access modules (ESLint rule).
- Server actions are protected by Next.js's built-in origin check. The JSON route handlers (`/api/applicant/answers`, `/api/room/[id]`) also check the `Origin` header (`src/lib/http.ts`). All input is validated with Zod.
- CSV exports neutralize spreadsheet formulas (cells starting with `= + - @` are prefixed).
- **Content Security Policy** (`src/proxy.ts`, `src/lib/csp.ts`): a fresh random nonce for every page. Scripts run only if they carry it (Next.js adds it to its own) or were loaded by such a script (`'strict-dynamic'`). In production there is no `'unsafe-inline'` or `'unsafe-eval'` anywhere, nothing loads from another origin, and plugins, frames, `<base>` tags and embedding by other sites are all blocked. Development adds only what Next.js needs for debugging (`'unsafe-eval'`, inline styles). Progress bars are drawn with SVG so no inline `style` attribute is needed. If a third-party script, font or frame is ever added, it must be added to the policy deliberately.
- **The home page's clock and weather (2026-12-15):** the visitor's approximate location comes from Vercel's own headers (city level) and is used for that one page view only: never stored or logged. Only the server calls Open-Meteo, with the location rounded to 0.1° (about 10 km) and no other detail, so the service never sees the visitor; the browser talks only to the Hub (`/api/sky`, `/api/sky/places`, both rate-limited to 60 per 10 minutes per visitor). A place the visitor picks is kept in a `hub_place` cookie on their device (SameSite=Lax, Secure on HTTPS, a year), checked against a strict shape (`placeShape`) and a real time zone before use; anything odd is ignored. Answers from Open-Meteo are checked too (finite numbers, a real time zone) and cut to length. Its requests time out after 2.5 s and the page still renders (no weather words, a clear scene) if it is down.
- Other security headers: `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Cross-Origin-Opener-Policy: same-origin`, and a `Permissions-Policy` that allows the camera and microphone only on the Hub's own pages.

### 3. Sign-in and sessions

- **No accounts since 2026-12-11 (owner's decision).** Applicants send one open form; the team shares one `/admin` password.
  - **The admin password** is stored only as a salted scrypt hash (N=2^17, r=8, p=1) in `hub_auth.admin_password`. Guessing is limited to 10 tries per client per 15 minutes. Setting it the first time and resetting it ("Forgot the password?") need a 6-digit code emailed to the Sprout2STEM Gmail (`ADMIN_EMAIL`, else `SMTP_USER`), never to an address typed on the page; the code lasts 10 minutes, at most 5 attempts, stored only as an HMAC. A new password signs out every other admin browser.
  - **Admin sessions** last 30 days: a random token in an httpOnly, Secure, SameSite=Lax cookie (`__Host-hub_admin`); only its HMAC is stored. Every admin database function checks that the session is live, so a page bug can't show requests to someone who isn't signed in.
  - **Shared password trade-off:** anyone who knows it can read every request, and there is no per-person log of who did what. Change it when someone leaves the team (Settings).
  - **Interview calls:** only someone with the admin password can start a call, admit, deny or end it. The applicant's link carries a key derived from the call id under `SESSION_PEPPER` (unguessable; the database stores only its hash) and stops working when the call ends. A waiting applicant receives nothing from the call until a team member admits them. Each person's messages are checked against their own secret (stored as an HMAC), rate-limited (400 per 10 minutes), and at most 4 people can be admitted. Audio and video go directly between browsers (encrypted by WebRTC); the Hub never receives or stores them. Setup messages are deleted after a day. Without a relay (TURN) server, a few strict networks can't connect; the team can share a backup Google Meet link instead.
  - **Interview booking:** the booking page's key is derived from the request id under `SESSION_PEPPER` (the database stores only its hash and checks it on every booking call); an applicant sees free times only, never who booked the others. Booking locks the time, so two people can't book it. The booking emails go only to the address typed in the request (once per request, plus confirmations and one reminder); the form's 5-per-hour limit and the daily email cap bound misuse.
  - **The open form** is limited to 5 requests per client per hour, has a hidden spam-trap field, stores a double-submitted form once, and emails only the team (never the address typed in), so it can't be used to send mail to strangers. Under 13 is turned away before anything is sent.
- **Login challenge.** After the password step the server stores a challenge (only the hash of a random token; the token sits in an `httpOnly` cookie for 15 minutes). A code can be sent, resent or used only with that challenge, so the email code can never replace the password. Sign-up keeps the new password's hash in the challenge until the email is verified; password reset marks the challenge verified after the code and allows 10 minutes to choose a new password, then signs the account out everywhere. "Forgot password" behaves the same whether or not the account exists.
- **Demo codes.** With `DEMO_SHOW_SIGNIN_CODES=true` (a demonstration only), codes appear on screen only for invented `@demo.sprout2stem.test` addresses while the data mode is synthetic. Real addresses always get a real email, so nobody can use the demo screen to get into a real account. The live site has this turned off since the demonstration was removed (2026-12-06), and the invented accounts no longer exist.
- **Sessions.** Random 256-bit token in an `httpOnly`, `SameSite=Lax` cookie (`__Host-hub_session` with `Secure` in production). Only an HMAC of the token is stored. Staff: 1-hour idle and 12-hour absolute timeout. Applicants: 2-hour idle, optional "remember this device" for 14 days.
- **Staff two-step sign-in.** The President, Recruitment Coordinator, department leads and Super Admin must set up an authenticator app (RFC 6238 TOTP, secret encrypted at rest, codes can't be reused within their 30-second window, 10 attempts per 15 minutes) and get one-time recovery codes. Staff also accept a confidentiality agreement before seeing applicant data. **On the live site this step is switched off** (`STAFF_TWO_STEP=off`, the owner's decision on 2026-12-06, because the executives share the admin account). Leaders there sign in with a password plus a 1-minute code emailed to the account. Anyone with the admin password and access to its Gmail inbox can therefore reach every applicant's data. Set `STAFF_TWO_STEP=required` and redeploy to turn it back on; the authenticators already set up keep working.
- **Step-up.** Deleting an account asks for a fresh email code (valid 10 minutes).
- **Interview requests** are written only through `hub.request_interview` (the applicant's own submitted application) and answered only through `hub.decide_interview_request` (President, coordinator, or the lead of a chosen department, without a conflict). The team notification addresses are set only through `hub.set_notification_emails` (President or Super Admin) and are invisible to applicants.

### 4. Data protection

- **Field encryption.** Parent or guardian name and email, accommodation details, meeting links and authenticator secrets are encrypted with AES-256-GCM (`FIELD_ENCRYPTION_KEY`) before they reach the database. The key can be rotated without downtime: during a rotation the Hub writes with the new key and reads both, and `npm run keys:rotate-field` re-encrypts stored values (it changes nothing if any value can't be read).
- **Age screen.** An "under 13" answer stores nothing: no cookie, no database row, no log entry. The end-to-end suite checks this.
- **Guardian acknowledgment** records that someone using the guardian's link typed a name and confirmed. **It does not verify legal guardianship**, and the Hub never says it does.
- **Deletion.** `hub.execute_deletion` removes the applicant's data, pseudonymizes their activity-log entries and stores a one-way tombstone (`HMAC(TOMBSTONE_PEPPER, "subject:" + user_id)`). A restore re-applies tombstones so deleted people don't come back.
- **Retention** starts report-only. Automatic deletion can be switched on rule by rule only after the adult adviser's approval is recorded (enforced in the database), and every run is logged.
- **Email without duplicates.** Resend calls carry an idempotency key. SMTP (organization Gmail) has none, so a failed send is retried only when the server certainly didn't take the message; anything uncertain waits for a person.
- **Backups** are encrypted with age (X25519) before they're written to disk. Only public keys are configured in the environment. Private keys live offline with two officers, never in the repository, the database or the app.
- **No AI scoring, ranking or automated decisions.** Every outcome is chosen by a person and recorded with a written rationale.
- **Recording only with consent.** **Interview recording is opt-in, in the interviewer's browser** (since 2026-12-09, on the owner's instruction; the original plan excluded it). The applicant must agree on their waiting-room page first (`hub.consent_to_recording`, kept as a consent record). Until they do, the database refuses to switch recording on (`hub.call_send` 'state'). Everyone in the call sees a "Recording" label. The host's browser draws the video onto a canvas, mixes the audio and records with MediaRecorder; the file (WebM, about 8 MB a minute, so around 300 MB for 40 minutes) downloads to the host's computer and is never uploaded. The Hub can't delete it, so the team must: the notice drafts promise deletion within 30 days after decisions are released. There is no playback or transcription in the Hub.

## Secrets

| Secret | Purpose | Where it may live |
|---|---|---|
| `SESSION_PEPPER` | HMAC for sessions and sign-in codes | Hosting environment variables, password manager |
| `FIELD_ENCRYPTION_KEY` | AES-256-GCM key for sensitive fields | Hosting environment variables, password manager |
| `TOMBSTONE_PEPPER` | Deletion tombstones (needed for restores) | Hosting environment variables, password manager |
| `JOBS_TICK_SECRET` | Authorizes `POST /api/internal/tick` | Hosting environment and the scheduler only |
| `CRON_SECRET` | Authorizes Vercel Schedules' calls to `POST /api/internal/tick` | Vercel Production environment only (random, sensitive; regenerate rather than store) |
| `RESEND_API_KEY` | Email provider (only if enabled) | Hosting environment variables |
| `SMTP_PASSWORD` | App password for the organization's Google account (only if `smtp` is enabled) | Hosting environment variables, password manager |
| `FIELD_ENCRYPTION_KEY_PREVIOUS` | Old key, only during a rotation | Hosting environment, removed afterwards |
| Runtime database URLs | One per runtime role | Hosting environment variables |
| `DATABASE_URL_ADMIN` | Migrations, seed, restore | Officer's computer only, **never** in hosting |
| `DATABASE_URL_BACKUP` | Backup script | Officer's computer only |
| age private keys | Decrypt backups | Offline, two officers, never online |

None of these are sent to the browser: server-only modules import `server-only`, and no variable uses the `NEXT_PUBLIC_` prefix. `.env*` files (except `.env.example`), `.local/`, backups and key files are git-ignored. The values in `.env.example` and the test suites are throwaway development values. **Losing `FIELD_ENCRYPTION_KEY` or `TOMBSTONE_PEPPER` makes encrypted fields or deletion records unusable**, so keep two copies in the password manager.

## Evidence (what was actually tested)

Run `npm test` (Vitest, real PostgreSQL 17, all migrations applied). Each item below is a passing test:

- **Catalog:** RLS is enabled and forced on every table. No runtime role has superuser, `BYPASSRLS` or role creation. `hub_definer` can't log in. Only `hub_definer` and the backup role bypass RLS. No runtime role owns a table. The applicant role has no privileges on evaluation tables and can't read `applications.stage`. `hub_auth` is reachable only by the sign-in and backup roles. Every definer function has a pinned `search_path` and none is granted to `PUBLIC`.
- **Applicant isolation:** an applicant reads only their own application, can't read internal stages, sees decisions only after release, can't act for someone else, can't see other applicants, gets the meeting link only after admission, and gets nothing when no identity is set.
- **Independent scoring:** panelists' scorecards and panel notes stay hidden until you submit. Private notes are author-only. Submitted scorecards can't be edited directly. Evidence is required. Amendments are recorded.
- **Staff scoping:** a conflict hides the applicant and blocks assignment. Unassigned interviewers see nothing. Department leads see only their department. The coordinator sees no evaluation content without a grant. Chapters are isolated. Coordinators and Presidents can't escalate roles. The jobs role can't read scores, evidence or notes.
- **Decisions:** only the President finalizes, and silent overwrites are blocked.
- **Panel-size rule:** admission is refused until the round's panel size ("Interviewers per panel", default 2) of assigned interviewers are present. An override needs a written reason, is logged, and notifies the President. The live round is set to 1 (owner's decision, 2026-12-06; see KNOWN_LIMITATIONS.md).
- **Content Security Policy** (`tests/unit/csp.test.ts`): no unsafe sources in production, development-only relaxations, fresh unguessable nonces, and a malformed nonce can't inject directives.
- **Integrity:** direct deletion of decisions and scorecards is refused. The activity log is append-only. A cycle won't open without approval.
- **Retention** (`tests/db/retention.test.ts`): a rule can't be switched on before the adviser's approval is recorded, even by a Super Admin; only a Super Admin can switch it; nothing is deleted without approval even if a rule were active; only the job runner can run it; drafts are kept while the cycle is open; only old data covered by active rules is deleted; each run is logged.
- **Key rotation** (`tests/db/rotation.test.ts`, `tests/unit/field-key-transition.test.ts`): nothing changes if a value can't be read, dry runs save nothing, values move to the new key and a second run changes nothing; during a rotation old values stay readable, new values use the new key, unknown keys and tampering are refused.
- **SMTP** (`tests/unit/smtp.test.ts`, against a local fake mail server): "sent" only when accepted; temporary refusals and unreachable servers are retried; a connection dropped mid-message is never retried.
- **Tombstones and authenticator reset:** only the President or a Super Admin can export tombstones or reset an authenticator. Nobody can reset their own, or one in another chapter. A reset removes the factor, ends the person's sessions and is logged.
- **Backups:** a real encrypted backup is restored, the file isn't readable without the key, a deleted applicant stays deleted after restore, and a restore into the wrong migration level is refused.

Run `npm run test:e2e` (Playwright, production build; Edge and WebKit, plus Android phone, iPhone and tablet sizes). It covers, through the real UI: under-13 storing nothing, the guardian contact requirement, the authenticator requirement for leaders (a wrong code is refused), interviewers refused on admin pages, refused the tombstone download and getting a 404 for an unassigned applicant, applicants redirected away from staff pages, the President resetting a colleague's authenticator, the Content Security Policy (a fresh nonce on every page and on every server-sent script tag, injected inline event handlers and `javascript:` links blocked, and no violations across public, applicant and staff pages including the QR code), the waiting room with three separate browsers (no Meet link until two interviewers are present and the applicant is admitted), scorecard independence, the sign-in rate limit (a sixth code for the same email within the hour is refused), and that submitting right after typing keeps the latest answer.

## Not covered or not done

- **No external penetration test or professional security review** has been done.
- **The rate limits are per email and per client key** (5 codes per email and 20 per client each hour; the browser tests check the per-email limit). A distributed attack could still send many codes to many different addresses up to the email caps. Cloudflare Turnstile was not integrated (see the Free-Tier Register).
- **Dependency audit** (`npm audit`) reported 0 known vulnerabilities on 2026-12-05. Re-check monthly.
- **Hosting-level controls** (TLS settings, log retention, provider access) depend on a provider that hasn't been chosen yet. See `docs/DEPLOYMENT.md`.
- **Email deliverability and spoofing protections** (SPF, DKIM, DMARC) require a domain Sprout2STEM controls (with Gmail, Google handles them for the gmail.com address). See the blockers in `docs/HANDOVER.md`.

## Reporting a problem

Tell the President and the Recruitment Coordinator directly (not in a public channel). If applicant data may have been exposed, follow "Suspected data exposure" in `docs/OPERATIONS_RUNBOOK.md`.
