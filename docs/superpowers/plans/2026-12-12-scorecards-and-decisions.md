# Scorecards and Decisions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Interviewers score each interview request on its department's rubric, and the team sends Accept / Waitlist / Not this time decisions from the Hub.

**Architecture:** Migration 0018 adds three small tables keyed by the open request, written and read only through SECURITY DEFINER functions that check the admin session (the pattern of 0014–0016). Rubric criteria and kit questions come from the existing tables through the request's track. Decision emails are pure functions in a client-safe module, so the preview and the sent email are the same text. The request page gains the questions, a scorecard form, a side-by-side comparison and a decision panel; the list gains two columns.

**Tech Stack:** PostgreSQL (RLS, SECURITY DEFINER), Next.js 16 server actions, React 19 `useActionState`, Vitest (embedded Postgres), Playwright + axe.

**Spec:** `docs/superpowers/specs/2026-12-12-scorecards-and-decisions-design.md`

## Global Constraints

- Every function checks `hub.admin_session_ok(p_hash)` first and raises `not_authorized` otherwise.
- Validation errors are raised as `validation: <sentence in lower case>`; actions show them capitalised with a full stop (as `addTimesAction` does).
- New tables: RLS enabled and forced, `grant all ... to hub_definer`, `grant select ... to hub_backup_ro`, nothing to runtime roles.
- Migration shape as 0016: `grant create on schema hub to hub_definer; set role hub_definer; ... reset role; revoke create ...`, with `revoke execute ... from public` and `grant execute ... to hub_applicant_rt`.
- No inline `style=`; field-journal tokens only; every control at least 44px.
- Live migration and deploy need the owner's OK in chat.

## Review Focus

- A department with no rubric: the page says "This department has no rubric yet" and saving refuses. DB test in Task 1.
- Two people typing the same name with different capitals ("maya", "Maya "): one scorecard, updated. DB test in Task 1.
- A double click on Send decision: one decision, one email per address (idempotency key `decision:<request>`). DB test (second decide refused) in Task 1; e2e counts emails in Task 3.
- An under-18 applicant: the guardian gets the copy. Unit test in Task 2, DB test returns `guardian_email` in Task 1.
- Deleting a request removes its scorecards and decision. DB test in Task 1.

---

### Task 1: Migration 0018 and its functions

**Files:**
- Create: `db/migrations/0018_scorecards_and_decisions.sql`
- Create: `tests/db/scorecards.test.ts`
- Modify: `tests/db/catalog.test.ts` (add `open_scorecards`, `open_criterion_scores`, `open_decisions` to the evaluation-table list)

**Interfaces (produces):**
- `hub.admin_request_rubric(p_hash text, p_request uuid) → table(rubric_id uuid, rubric_name text, criterion_id uuid, position int, name text, description text, levels jsonb)`; `levels` = `[{level, descriptor}]` by level.
- `hub.admin_request_kit(p_hash text, p_request uuid) → table(position int, prompt text, guidance text, minutes int)`.
- `hub.admin_list_scorecards(p_hash text, p_request uuid) → table(id uuid, scorer_name text, status text, recommendation text, summary text, updated_at timestamptz, submitted_at timestamptz, scores jsonb)`; `scores` = `[{criterion_id, score, note}]`.
- `hub.admin_save_scorecard(p_hash text, p_request uuid, p_scorer text, p_scores jsonb, p_recommendation text, p_summary text, p_submit boolean) → uuid` (upsert on request + lower(trim(name))).
- `hub.admin_delete_scorecard(p_hash text, p_scorecard uuid) → void`.
- `hub.admin_get_decision(p_hash text, p_request uuid) → table(outcome text, note text, decided_at timestamptz, submitted int, needed int)` (one row, outcome null before a decision).
- `hub.admin_decide(p_hash text, p_request uuid, p_outcome text, p_note text) → table(first_name text, email text, guardian_email text, department text)`; marks the request handled.
- `hub.admin_request_progress(p_hash text) → table(request_id uuid, submitted int, needed int, outcome text)`.

Validation sentences: "write your name" (1–80 chars), "this department has no rubric yet", "a decision has been sent, so scorecards are locked", "a score doesn't match this department's rubric" (unknown criterion or score outside 1–4), "choose a recommendation" (unknown value), "score every criterion before submitting", "choose a recommendation before submitting", "choose a decision", "a decision was already sent", "the decision opens once N interviewers have submitted scorecards".

- [ ] **Step 1: Failing tests** in `tests/db/scorecards.test.ts`: "the scoring sheet is the department's rubric and kit"; "a draft saves with gaps, submitting needs every criterion and a recommendation"; "one scorecard per name, whatever the capitals"; "a decision opens at the round's minimum and is sent once"; "after a decision, scorecards are locked and the request is handled"; "a department with no rubric says so"; "the list shows progress and the decision"; "nothing without an admin session"; "deleting the request deletes its scores and decision". Plus the catalog list addition.
- [ ] **Step 2: Run** `npx vitest run tests/db/scorecards.test.ts tests/db/catalog.test.ts`. Expected: FAIL (functions missing).
- [ ] **Step 3: Write the migration.**
- [ ] **Step 4: Run** the same. Expected: PASS, then `npm test` all green.
- [ ] **Step 5: Commit** `feat: scorecards and decisions in the database (migration 0018)`.

### Task 2: Decision emails

**Files:**
- Create: `src/lib/email/signature.ts` (`export const SIGNATURE`, moved from templates.ts, which imports it)
- Create: `src/lib/decisions/emails.ts`
- Test: `tests/unit/decision-emails.test.ts`

**Interfaces (produces):** `type Outcome = "accept" | "waitlist" | "decline"`; `OUTCOME_LABEL: Record<Outcome, string>` = Accepted / Waitlist / Not this time; `decisionEmail({ outcome, firstName, department, note?, forGuardian? }) → { subject: string; text: string }`.

Copy: accept subject "Welcome to Sprout2STEM, {first}!", text has "We'd love you to join the {department} team." and "The {department} team will email you soon about your first meeting."; waitlist subject "Your Sprout2STEM interview: you're on the waitlist", text has "If a spot opens this round, we'll email you right away."; decline subject "Your Sprout2STEM interview", text has "we can't offer you a spot this round" and "You're welcome to apply again in a future round."; a non-empty note adds "A note from the team:\n{note}"; `forGuardian` opens with "Hello," and "You're getting a copy because {first} is under 18." instead of "Hi {first},". Every email ends with SIGNATURE.

- [ ] Failing test → run (FAIL: module missing) → implement → run (PASS) → commit `feat: decision emails`.

### Task 3: Request page and list

**Files:**
- Create: `src/app/admin/(main)/requests/actions.ts` (`saveScorecardAction(prev, fd)`, `deleteScorecardAction(fd)`, `sendDecisionAction(prev, fd)`)
- Create: `src/app/admin/(main)/requests/[id]/scorecard-form.tsx`, `decision-form.tsx` (client)
- Modify: `src/app/admin/(main)/requests/[id]/page.tsx`, `src/app/admin/(main)/page.tsx`
- Test: `tests/e2e/scorecards.spec.ts`

Form fields: `request`, `scorer`, `score:<criterionId>` (1–4 radios), `note:<criterionId>`, `recommendation`, `summary`, `intent` = draft | submit (the clicked button, passed as the FormData submitter). Decision: `request`, `outcome`, `note`. `sendDecisionAction` calls `admin_decide` and queues `decisionEmail` to the applicant (template `decision.<outcome>`) and the guardian (same template, `forGuardian`) in the same transaction, key `decision:<request>`, then `sendQueuedSoon`. Page order: Interview, Interview questions (in a `<details>`), Scorecards (comparison of submitted cards: criteria × scorers + average, recommendations, summaries; drafts named as in progress; Edit / Remove per card until a decision), Decision, Details, Answers. List: "Scores" ("1 of 2", or "—" without a rubric) and "Decision" badge.

- [ ] **Step 1: Failing e2e** "two interviewers score a request and the team sends the decision": seed a request; the questions list shows; the decision panel says it opens once 2 interviewers have submitted scorecards (0 so far); Maya submits (all level 3, Yes), Jordan submits (all 4, Strong yes); the comparison shows both and the average 3.5; choose Accept, note "See you Saturday!", Preview email shows "Welcome to Sprout2STEM, {first}!" and the note; Send decision → "Decision sent" and badge "Accepted", the scorecard form is gone; exactly one `decision.accept` email to the applicant; the list row shows "2 of 2" and "Accepted"; no axe violations.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** plus `a11y.spec.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: score requests and send decisions from the Hub`.

### Task 4: Verify and document

- [ ] `npm run check`; full Playwright (all projects); production-mode `csp`, `a11y`, `scorecards` on desktop.
- [ ] Screenshots of the request page (scoring, comparison, decision preview) at desktop and phone.
- [ ] HANDOVER, ARCHITECTURE, SECURITY notes. Commit.
- [ ] Ask the owner to OK the live migration and the deploy.
