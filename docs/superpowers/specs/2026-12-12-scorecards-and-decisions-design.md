# Scorecards and decisions — design

Approved by the owner on 2026-12-12 ("Approve, build it").

## Why

The home page promises that two interviewers are always present and that every applicant is scored on the same department rubric, then hears back. Since accounts were removed (2026-12-11), the admin pages have nowhere to score, and decisions go out by hand from Gmail. This adds both, built on what each department already has: a published rubric (criteria with four described levels) and an interview kit (questions with guidance), linked through the request's track.

## Goals

- Interviewers score each request on its department's rubric: a level 1–4 per criterion with an optional note, an overall recommendation (strong yes, yes, no, strong no) and a summary. Drafts can be saved; submitting needs every criterion and a recommendation.
- One shared admin password, so interviewers type their name. One scorecard per name per request (names compared case-insensitively); saving again updates it.
- Submitted scorecards show side by side, per criterion, with the average.
- The request page also lists the department's interview questions and guidance.
- A decision (Accept, Waitlist, Not this time) with an optional personal note opens once the round's `min_interviewers` (2 this round) have submitted scorecards. The team previews the exact email, then sends it. It goes to the applicant and, if they are under 18, a copy goes to their guardian. Sending is final: the request is marked handled and its scorecards lock.
- The request list shows "Scores" (e.g. "1 of 2") and "Decision".

## Non-goals

Editing rubrics or kits in the Hub; holding decisions until a release date; changing a decision once sent (the team emails the applicant from Gmail instead); per-person accounts.

## Anti-goals

- A decision email that goes out without the team seeing it first, or twice.
- Scores readable without the admin password.
- A department with no rubric breaking the page (it says so instead).

## Approaches considered

1. **Reuse the old `hub.scorecards` / `hub.decisions` tables.** They're tied to `hub.interviews`, `hub.applications` and `hub.staff_members` (accounts), which open requests don't use. Rejected.
2. **New small tables keyed by the open request (chosen):** `hub.open_scorecards`, `hub.open_criterion_scores`, `hub.open_decisions`, read and written only through SECURITY DEFINER functions that check the admin session, like the rest of the admin pages. Rubric criteria and kit questions are read from the existing tables through the request's track.
3. **Store scores as JSON on the request.** Simpler, but loses the per-criterion integrity checks. Rejected.

## Decided with the owner

Names instead of accounts; decisions unlock at the round's minimum interviewers; three outcomes plus a personal note; preview then send, immediately and finally; guardian copied for under-18s; list columns.

## Left to the builder

Email wording (plain text, kind, names the next step, in the existing template style); layout of the scorecard and comparison within the field-journal look; validation messages.
