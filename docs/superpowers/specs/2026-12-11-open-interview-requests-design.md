# Open interview requests and a password-protected /admin

Date: 2026-12-11. Owner: the President (chapter admin). Status: approved by the owner on 2026-12-11.

## Why

Sign-in kept failing for the owner (email + password + emailed code), and every failure blocked the team. The owner wants **no accounts at all**: anyone can request an interview, each request is emailed to the Sprout2STEM Gmail, and the team reads requests at `/admin`, behind **one password that the owner sets and that stays saved**.

## Goals

- A public form at `/apply` that anyone can fill in, with no account, sign-in or code.
- The form asks the **team's existing questions**: the shared questions plus the chosen department's section from the currently published application form (form version 3 today, written from the department Google Forms).
- Every request is **emailed to the Sprout2STEM Gmail** (and the team notification addresses), with all answers in the email.
- `/admin` shows the requests: a list, each request's full answers, "Mark as handled", and "Delete".
- `/admin` is protected by a single password. It is saved (scrambled) in the database and stays until changed. The browser stays signed in for 30 days.
- Every old sign-in page (sign-in, sign-up, forgot password), the applicant portal and the staff hub are removed from the site.

## Non-goals

- No scorecards, deliberation, decisions, scheduling, video room or analytics (the owner chose "just the requests").
- No applicant accounts, status pages or emails to applicants. The team replies from Gmail.
- No per-person staff logins; the team shares the one `/admin` password.
- No deletion of existing data. Old tables and rows stay in the database untouched.

## Anti-goals (would make this a failure even if it works)

- Anyone other than the owner being able to set or reset the `/admin` password.
- The `/admin` password being "forgotten" by the site (lost on deploy, kept only in the browser, or reset by a restart).
- Storing anything about an applicant under 13.
- The open form becoming a way to send email to arbitrary addresses (spam through the Sprout2STEM Gmail).

## Approaches considered

1. **Build it inside the existing Hub (chosen).** Same address (sprout2stem-interview-hub.vercel.app), same Neon database, same Gmail sending, same questions. New tables in a new migration; old routes removed.
2. A brand-new small site. Rejected: new address, new database, email set up again, questions copied by hand.
3. Keep the current application system and create hidden accounts behind the scenes. Rejected: keeps all the complexity that caused the problems.

## Design

### Public form (`/apply`)

1. Age step first: "Under 13" ends the form with the existing not-eligible page and stores nothing. "13–17" or "18 or older" continues.
2. Fields: first name, last name, email, grade, school (optional), parent or guardian email (required for 13–17), department (the departments with an active track in the open cycle), times they're free (free text), then the shared questions and the chosen department's questions from the open cycle's published form version (`hub.form_questions`, `track_id` null = shared). Question kinds, required flags, options and max lengths are honoured as the current application form does.
3. A required "I've read the privacy notice" tick box linking to `/privacy`.
4. On submit: server validation (same rules as the old form), a hidden honeypot field, and a rate limit per client (the existing `allow()`), e.g. 5 requests per hour per client. Then the request is stored, the team email is queued and sent right away (`enqueueEmail` + `sendQueuedSoon`), and a thank-you screen shows a reference number (S2S-####, reusing the applicant-number style).
5. If no cycle is open or no form version is published, `/apply` says requests are closed (no form).

### Email to the team

- To: the Sprout2STEM Gmail (`SMTP_USER`) plus the `notification_emails` setting, de-duplicated.
- Subject: "Interview request: <name> (<department>)". Body: reference, name, email, grade, school, age group, guardian email, department, free times, then every question with its answer, and a link to `/admin`.
- Nothing is emailed to the applicant (prevents spam through the form). The thank-you screen tells them the team will reply by email.

### `/admin`

- **First time (no password saved yet):** "Set up the admin password". A button emails a 6-digit code to the Sprout2STEM Gmail (`SMTP_USER`) only. Entering the code lets you choose the password (twice, with "Show password"). Only someone with that Gmail can do this.
- **Sign in:** password only, with "Show password". Rate-limited (10 tries per 15 minutes per client). A wrong password says "That password is wrong."
- **Forgot password:** the same emailed-code flow to the Sprout2STEM Gmail, then a new password. It signs out all other admin browsers.
- **Signed in:** a session cookie (httpOnly, Secure, SameSite=Lax) valid 30 days; only its hash is stored.
- **Requests list:** newest first: reference, name, department, grade, received date, handled or not. Filter: "New" / "All".
- **Request page:** every field and answer; "Mark as handled" / "Mark as new"; "Delete" (with confirmation; removes the row).
- **Settings:** change password (current + new + confirm), sign out.

### Storage (new migration `0014_open_requests.sql`)

- `hub_auth.admin_password` (one row: scrypt hash, changed_at) and `hub_auth.admin_sessions` (token hash, created, expires, revoked). Used through `authSql()` (`hub_auth_rt`).
- Code purposes for `hub_auth.email_codes` extended with `admin_setup`.
- `hub.open_requests`: id, chapter_id, cycle_id, form_version_id, track_id, reference number, applicant fields, answers (jsonb: question id, label snapshot, answer), handled_at, created_at. Row-level security forced, no direct table grants to runtime roles.
- Writes and reads go through SECURITY DEFINER functions (the Hub's existing pattern):
  - `hub.submit_open_request(...)` validates against the published form's questions and stores the row. Granted to the role the public pages already use.
  - `hub.admin_list_requests(p_session_hash, ...)`, `hub.admin_get_request(...)`, `hub.admin_set_handled(...)`, `hub.admin_delete_request(...)` each first check that the session hash is a live row in `hub_auth.admin_sessions`, so the database itself refuses requests without a signed-in admin.
- Retention follows the existing daily retention report; nothing new is automated.

### Removed from the site

- Pages: `/sign-in`, `/sign-up`, `/forgot-password`, `/start`, `/apply/continue`, `/guardian/[token]`, everything under `/portal` and `/hub`.
- API routes for applicants and the video room (`/api/applicant/*`, `/api/room/*`).
- Old addresses redirect: `/sign-in`, `/sign-up`, `/start`, `/portal/*` → `/apply`; `/hub/*` → `/admin`.
- The home page's buttons become "Request an interview" (→ `/apply`); "Sign in" links go.
- Code that nothing uses any more after this is deleted where typecheck and lint stay clean; database objects stay.
- Kept: `/`, `/privacy`, `/api/health`, `/api/internal/tick` (the job runner still sends queued email), the CSP proxy.

### Tests

- Remove end-to-end tests for removed flows (applicant journey, staff, room, access).
- New end-to-end tests: under-13 stores nothing; a full request stores one row and queues one team email; required fields and department questions are enforced; honeypot and rate limit; `/admin` first-time setup with code, sign-in, wrong password message, show password, forgot password, change password, sign out, list/detail/handled/delete; `/admin` pages and admin functions refuse without a session; old URLs redirect.
- Keep accessibility, CSP and phone/tablet checks, pointed at `/`, `/apply` and `/admin`.

### Rollout

1. Run the new migration on the live Neon database first (owner connection, as in DEPLOYMENT.md). The owner approves this in chat.
2. `vercel deploy --prod` (the owner approves in chat).
3. The owner opens `/admin`, emails the setup code to the Sprout2STEM Gmail, and chooses the password.
4. Submit one test request with an invented name and the owner's own email, check the Gmail, then delete it in `/admin`.

## Left to the builder

- Exact page layout and wording (keep the site's existing look and components).
- Exact rate-limit numbers within the ranges above.
- Which runtime role the public pages use for `hub.submit_open_request` (whichever `getPublicData` already uses).

## Calls made without the owner (can be changed)

- Setup and reset of the `/admin` password by a code emailed to the Sprout2STEM Gmail.
- 30-day sign-in on the admin's browser.
- No email to applicants.
- The form lives at `/apply`, so links already shared keep working.
- "Mark as handled" and "Delete" on requests.
- Old data stays in the database.
- Each request records which privacy notice version was accepted (as the old consent records did).
- Reference numbers come from the existing applicant-number sequence, so they never repeat an old S2S number.
- Team emails go out at priority 1 (interview logistics) under the existing daily email cap; if Gmail is down, the request is still saved and the job runner retries the email.

## Known consequences

- Anyone who applied with an account since 2026-12-06 can no longer sign in to see their application. Their data stays in the database (not shown in `/admin`).
- The President account and any interviewer accounts stop working; everyone uses the shared `/admin` password.
- The privacy notice still describes accounts; its wording needs updating (adult adviser review) as a follow-up.
