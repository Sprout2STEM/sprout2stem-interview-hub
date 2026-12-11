# Open Interview Requests Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace accounts with an open interview-request form at `/apply` that emails the Sprout2STEM Gmail, plus a `/admin` request list behind one saved password.

**Architecture:** New migration `0014_open_requests.sql` adds `hub.open_requests` (written and read only through SECURITY DEFINER functions) and `hub_auth.admin_password` / `hub_auth.admin_sessions`. The public form runs as `hub_applicant_rt` with no identity (like `getPublicData`); every admin database function takes the admin session's token hash and refuses unless it is live. Old account pages are deleted and their URLs redirected.

**Tech Stack:** Next.js 16.5 App Router (server actions), React 19, TypeScript, PostgreSQL 17 (embedded locally, Neon live), `postgres` client, Vitest (DB tests), Playwright (Edge).

**Spec:** `docs/superpowers/specs/2026-12-11-open-interview-requests-design.md`

## Global Constraints

- Under 13 → nothing stored, the not-eligible message shows.
- `/admin` password setup and reset only by a code emailed to `adminEmail()` = `ADMIN_EMAIL` env, else `SMTP_USER`. Never to an address typed on the page.
- Admin session: random token in an httpOnly cookie (`__Host-hub_admin` in production, `hub_admin` otherwise), SameSite=Lax, Secure in production, 30 days; only `hashSessionToken(token)` stored.
- Password rules: `passwordProblem(password, adminEmail())` from `src/lib/auth/password.ts`; stored with `hashPassword`.
- Rate limits via `allow()`: admin sign-in 10 / 900 s per client; open request 5 / 3600 s per client; admin code 10 / 3600 s (inside `requestEmailCode`).
- Nothing emailed to applicants. Team email = `adminEmail()` ∪ `notification_emails`, de-duplicated, priority 1.
- Reference shown as `S2S-` + 4-digit zero-padded number from `hub.applications_applicant_number_seq`-style identity shared with applications (use `nextval` on the applications identity sequence).
- Old data and old database objects are not deleted.
- Copy: wrong admin password → "That password is wrong." Closed form → "Interview requests aren't open right now."

## Review Focus

1. Someone double-clicks "Send request" → exactly one row and one team email (idempotency key = request id; button disabled while pending).
2. The published form changes between page load and submit → submit validates against the current published version and asks them to reload if a question id no longer exists.
3. An admin page is opened after the session expired or was revoked by "Forgot password" → redirect to `/admin` sign-in, no data shown.
4. A department section with zero questions → form still works (shared questions only).
5. Very long answers or pasted text over `max_length` → refused with the question's label in the message, nothing stored.

---

### Task 1: Migration 0014 and database tests

**Files:**
- Create: `db/migrations/0014_open_requests.sql`
- Test: `tests/db/open-requests.test.ts`

**Interfaces:**
- Produces (SQL):
  - `hub_auth.admin_password(id boolean primary key default true check (id), password_hash text not null, changed_at timestamptz not null default now())`
  - `hub_auth.admin_sessions(id uuid pk, token_hash text unique not null, created_at, expires_at timestamptz not null, revoked_at timestamptz)`; RLS + `auth_rt_all` policy + grants to `hub_auth_rt`, select to `hub_backup_ro`, all to `hub_definer` (same as `login_challenges` in 0010).
  - `email_codes` and `login_challenges` purpose checks extended with `'admin_setup'`.
  - `hub.open_requests(id uuid pk, chapter_id, cycle_id, form_version_id, track_id, reference bigint unique not null, first_name, last_name, email, grade, school null, age_group text check in ('13_17','18_plus'), guardian_email null, available_times, answers jsonb not null, privacy_notice_version text, handled_at null, created_at)`; RLS forced, select/delete to nobody but `hub_definer` and `hub_backup_ro` (select).
  - `hub.submit_open_request(p_track uuid, p_first text, p_last text, p_email text, p_grade text, p_school text, p_age_group text, p_guardian text, p_times text, p_answers jsonb, p_notice text) returns table(id uuid, reference bigint)` — requires `hub.actor_kind() = 'applicant'`, `hub.uid() is null`; open cycle; published form version; track active in that cycle; validates every question (`track_id is null or = p_track`): required, kind/options, `max_length`; unknown question ids → `validation: reload`; guardian required for `13_17`; stores label snapshot per answer. Granted to `hub_applicant_rt`.
  - `hub.admin_session_ok(p_hash text) returns boolean` (internal), and `hub.admin_list_requests(p_hash text, p_only_new boolean)`, `hub.admin_get_request(p_hash text, p_id uuid)`, `hub.admin_set_handled(p_hash text, p_id uuid, p_handled boolean)`, `hub.admin_delete_request(p_hash text, p_id uuid)` — each raises `not_authorized` unless `admin_session_ok`. Granted to `hub_applicant_rt`.

- [ ] **Step 1: Write the failing DB tests** in `tests/db/open-requests.test.ts` using `buildScenario()`, `as("hub_applicant_rt", { userId: null, chapterId: s.chapterA, actorKind: "applicant" }, …)` and `admin()`:
  - `it("stores a valid request and returns a reference")` → one row, `reference > 0`.
  - `it("refuses a missing required answer, an unknown option, an over-long answer, and 13-17 without a guardian")` → each `errorOf(...)` matches `/validation/`.
  - `it("refuses when no cycle is open")` → `/closed/`.
  - `it("admin functions refuse without a live session")` → bad hash, expired, revoked each `/not_authorized/`; a live session row lists the request, sets handled, deletes it.
  - `it("hub_applicant_rt cannot read open_requests directly")` → `select * from hub.open_requests` returns 0 rows or permission error.
- [ ] **Step 2: Run** `npx vitest run tests/db/open-requests.test.ts` → FAIL (function does not exist).
- [ ] **Step 3: Write `0014_open_requests.sql`** following 0010/0013 (header comment, `set role hub_definer` for functions, `set search_path = pg_catalog, hub, pg_temp`, revoke from public then grant).
- [ ] **Step 4: Run** the test file → PASS; `npx vitest run tests/db` → all PASS.
- [ ] **Step 5: Commit** `feat(db): open interview requests and admin password tables`.

### Task 2: Admin auth library

**Files:**
- Create: `src/lib/admin/auth.ts`
- Modify: `src/lib/auth/codes.ts` (`CodePurpose` + TTL `admin_setup: 600`), `src/lib/auth/challenge.ts` (`ChallengePurpose` + `"admin_setup"`), `src/lib/email/templates.ts` (`verificationCode` purpose `"admin_setup"` wording), `src/lib/config.ts` (`ADMIN_EMAIL: z.string().email().optional()`)

**Interfaces:**
- Produces (`src/lib/admin/auth.ts`, all server-only):
  - `adminEmail(): string | null`
  - `hasAdminPassword(): Promise<boolean>`
  - `setAdminPassword(password: string): Promise<void>` (hash, upsert, revoke all admin sessions)
  - `checkAdminPassword(password: string): Promise<boolean>`
  - `startAdminSession(): Promise<void>` (cookie, 30 days)
  - `adminSessionHash(): Promise<string | null>` (live session's token hash or null)
  - `requireAdmin(): Promise<string>` (hash, else `redirect("/admin")`)
  - `endAdminSession(): Promise<void>`
- Consumed by Tasks 4.
- Tested through Task 4's end-to-end tests (DB-dependent, cookie-dependent).

- [ ] **Step 1: Implement** the functions above with `authSql()`, `hashSessionToken`/`randomToken` from `@/lib/crypto`, cookie options from Global Constraints.
- [ ] **Step 2: Run** `npm run typecheck && npm run lint` → clean.
- [ ] **Step 3: Commit** `feat(admin): saved admin password and 30-day sessions`.

### Task 3: Open request form at `/apply` and the team email

**Files:**
- Create: `src/lib/open-requests/form.ts`, `src/lib/open-requests/validate.ts`, `src/app/(public)/apply/request-form.tsx`, `src/app/(public)/apply/actions.ts` (replace), `src/app/(public)/apply/page.tsx` (replace), `src/app/(public)/apply/not-eligible/page.tsx`, `src/app/(public)/apply/thanks/page.tsx`
- Modify: `src/lib/email/templates.ts` (`openRequestToTeam`)
- Delete: `src/app/(public)/apply/apply-form.tsx`, `messages.ts`, `continue/`
- Test: `tests/unit/open-request-validate.test.ts`, `tests/e2e/open-request.spec.ts`

**Interfaces:**
- Produces:
  - `loadOpenForm(): Promise<OpenForm | null>` where `OpenForm = { cycle: { id, name }, formVersionId: string, tracks: { id, name, description }[], shared: Question[], byTrack: Record<string, Question[]> }` (`Question` from `src/lib/applicant/data.ts`, moved to `src/lib/open-requests/form.ts` if `data.ts` is deleted in Task 5).
  - `validateOpenRequest(form: OpenForm, input: RawOpenRequest): { ok: true; value: CleanOpenRequest } | { ok: false; fieldErrors: Record<string, string>; error: string }` (pure).
  - `openRequestToTeam(r: { reference: string; name: string; email: string; grade: string; school: string | null; ageGroup: string; guardian: string | null; department: string; times: string; answers: { label: string; answer: string }[]; adminUrl: string }): Rendered`
  - `submitOpenRequest(prev: OpenRequestState, form: FormData): Promise<OpenRequestState>` server action → `redirect("/apply/thanks?ref=S2S-0001")` on success.
- Form field names: `age` (`under_13` | `13_17` | `18_plus`), `first_name`, `last_name`, `email`, `grade`, `school`, `guardian_email`, `track`, `times`, `privacy` (on), `website` (honeypot, must be empty), `q_<questionId>` (multi_choice: repeated).

- [ ] **Step 1: Write unit tests** `tests/unit/open-request-validate.test.ts`: required shared question missing → `fieldErrors["q_<id>"]` set; department question required only for its own track; `single_choice` value not in options refused; `13_17` without guardian refused; over `max_length` refused with the label in the message; valid input → `ok: true`, answers include label snapshot.
- [ ] **Step 2: Run** `npx vitest run tests/unit/open-request-validate.test.ts` → FAIL.
- [ ] **Step 3: Implement** `validate.ts` and `form.ts` (`withApplicant(null, …)`: open cycle via `openCycle`, published `form_versions`, `form_questions`, tracks of that cycle).
- [ ] **Step 4: Run** unit tests → PASS.
- [ ] **Step 5: Write e2e** `tests/e2e/open-request.spec.ts`:
  - `"under 13 stores nothing"` → choose Under 13 → `/apply/not-eligible`; `count(*) from hub.open_requests` unchanged.
  - `"a full request is stored once and emails the team"` → fill everything for the first track, double-click "Send request" → `/apply/thanks` shows `S2S-`; exactly 1 new row; exactly 1 `hub.outbound_emails` row with template `open_request.team` per team address.
  - `"missing answers are shown next to the question"` → submit empty → alert "Check the highlighted fields." and a field error under a required question.
  - `"13-17 needs a parent or guardian email"`.
  - `"the honeypot drops the request silently"` → fill `website` → thanks page, no row.
- [ ] **Step 6: Implement** the page, client form (age step first; then fields; department `select` reveals that track's questions; `SubmitButton` disables while pending), action (honeypot, rate limit, `validateOpenRequest`, `hub.submit_open_request`, `enqueueEmail` to each team address with key `open_request:<id>:<address>`, `sendQueuedSoon`), thanks and not-eligible pages.
- [ ] **Step 7: Run** `npx playwright test tests/e2e/open-request.spec.ts --project=desktop` → PASS.
- [ ] **Step 8: Commit** `feat: open interview request form emailed to the team`.

### Task 4: `/admin`

**Files:**
- Create: `src/app/admin/layout.tsx`, `src/app/admin/page.tsx` (setup / sign-in / list depending on state), `src/app/admin/actions.ts`, `src/app/admin/setup-form.tsx`, `src/app/admin/sign-in-form.tsx`, `src/app/admin/forgot/page.tsx`, `src/app/admin/requests/[id]/page.tsx`, `src/app/admin/settings/page.tsx`, `src/app/admin/settings/change-password-form.tsx`
- Test: `tests/e2e/admin.spec.ts`

**Interfaces:**
- Consumes: Task 2 functions; Task 1 `hub.admin_*` functions via `withApplicant(null, tx => tx\`select * from hub.admin_list_requests(${hash}, ${onlyNew})\`)`.
- Server actions: `sendSetupCode`, `verifySetupCode`, `saveNewPassword` (setup and forgot share these; challenge purpose `admin_setup`), `adminSignIn`, `adminSignOut`, `changeAdminPassword`, `setHandled`, `deleteRequest`.

- [ ] **Step 1: Write e2e** `tests/e2e/admin.spec.ts` (`ADMIN_EMAIL=admin@demo.sprout2stem.test` in `scripts/e2e-server.ts`; codes shown on screen; `shownCode()` helper):
  - `"first visit sets the password with a code to the team Gmail"` → "Set up the admin password" → "Email me a setup code" → code → password twice with "Show passwords" → lands on the list.
  - `"sign in: wrong password says so, right password opens the list, and stays signed in"` → new context: wrong → "That password is wrong."; right → list; reload → still list.
  - `"requests: list, open, mark handled, delete"` (seeds one row through the form first).
  - `"forgot password signs out other browsers"` → second context signed in; reset in first; second reload → sign-in page.
  - `"change password needs the current one"`; `"sign out"`.
  - `"admin pages refuse without a session"` → `/admin/requests/<id>` and `/admin/settings` redirect to `/admin` sign-in.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat: /admin with saved password and request list`.

### Task 5: Remove the account system

**Files:**
- Delete: `src/app/(public)/sign-in`, `sign-up`, `forgot-password`, `start`, `guardian`, `src/app/(applicant)`, `src/app/hub`, `src/app/api/applicant`, `src/app/api/room`, then any `src/lib`/`src/components` module no longer imported (follow typecheck/lint; keep `src/lib/jobs`, `src/lib/email`, `src/lib/db`, `src/lib/auth/{password,codes,challenge,rate-limit,demo}.ts`, `src/lib/crypto.ts`, `src/lib/csp.ts`).
- Delete tests: `tests/e2e/applicant.spec.ts`, `staff.spec.ts`, `room.spec.ts`, `access.spec.ts`; update `a11y.spec.ts`, `csp.spec.ts`, `responsive.spec.ts` to `/`, `/apply`, `/admin`.
- Modify: `next.config.ts` (`redirects()`: `/sign-in`, `/sign-up`, `/forgot-password`, `/start`, `/start/:p*`, `/portal`, `/portal/:p*`, `/apply/continue` → `/apply`; `/hub`, `/hub/:p*` → `/admin`; `permanent: false`), `src/app/(public)/layout.tsx` (header link "Request an interview" → `/apply`, no viewer lookup), `src/app/(public)/page.tsx` (buttons → `/apply`, drop invite/sign-in wording).
- Test: `tests/e2e/redirects.spec.ts` → each old URL lands on the right page.

- [ ] **Step 1: Write** `tests/e2e/redirects.spec.ts`. **Step 2: Run** → FAIL. **Step 3: Delete and modify.** **Step 4: Run** `npm run check` and the full e2e suite (desktop) → PASS.
- [ ] **Step 5: Commit** `feat: remove accounts, applicant portal and staff hub from the site`.

### Task 6: Docs

**Files:** `README.md`, `docs/HANDOVER.md`, `docs/ARCHITECTURE.md`, `docs/SECURITY.md`, `docs/OPERATIONS_RUNBOOK.md` (admin password setup/reset), `.env.example` (`ADMIN_EMAIL`).

- [ ] **Step 1: Update** route map, workflows, security notes (single shared admin password, session, codes to the Gmail), runbook "Setting or resetting the /admin password".
- [ ] **Step 2: Commit** `docs: open requests and /admin`.

### Task 7: Live rollout (owner approves each step in chat)

- [ ] **Step 1:** `npm run build` locally → succeeds.
- [ ] **Step 2:** Live migration with the owner connection (DEPLOYMENT.md step 3 pattern) → `0014` applied.
- [ ] **Step 3:** `vercel deploy --prod` → Ready; `/apply` 200; `/admin` shows "Set up the admin password"; `/sign-in` redirects to `/apply`.
- [ ] **Step 4:** Owner sets the password at `/admin` (code to the Sprout2STEM Gmail).
