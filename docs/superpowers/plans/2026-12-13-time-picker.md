# Interview Time Picker Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the booking page's per-day pill walls with a soonest-time button, a day strip, the chosen day's times grouped into morning/afternoon/evening, and a ticket to confirm.

**Architecture:** A pure grouping module turns the free slots into days with parts of day; the existing client `BookingPicker` renders it with local state for the chosen day and time. No server or database changes.

**Tech Stack:** React 19 client component, Tailwind v4 classes, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-13-time-picker-design.md`

## Global Constraints

- Part boundaries in the chapter's time zone: Morning before 12:00, Afternoon 12:00 to 16:59, Evening from 17:00.
- Copy (exact): "Soonest free time: <day>, <time>"; group names "Morning", "Afternoon", "Evening" with "<n> free"; day strip group label "Days"; day button accessible name "<full day>, <n> free times"; ticket "Admit one · Sprout2STEM interview"; buttons "Book this time", "Pick another".
- Times keep their accessible names starting with the time ("3:00 PM …").
- Classes only (no inline `style=`); new motion finite and off with reduced motion.

## Review Focus

- A slot at exactly 12:00 PM and 5:00 PM lands in Afternoon and Evening (Task 1 tests).
- A slot just after midnight in the chapter's zone groups under the right day even if the server runs in UTC (Task 1 test with a UTC-midnight-adjacent time).
- After a booking attempt fails and the list refreshes, a chosen day that no longer has times falls back to the first day (Task 2: state reset on missing key).
- Phone width: the day strip scrolls sideways inside itself, the page never does (Task 3 responsive run).
- The applicant's own time still shows on each time and in the ticket (Task 2).

---

### Task 1: Grouping logic

**Files:** Create `src/lib/booking/day-parts.ts`; Test `tests/unit/day-parts.test.ts`

**Interfaces — Produces:**
- `type Part = "morning" | "afternoon" | "evening"`
- `partOfDay(at: Date, tz: string): Part`
- `groupByDay<T extends { start: string }>(slots: T[], tz: string): { key: string; slots: T[]; parts: { part: Part; slots: T[] }[] }[]` (days and slots in input order; empty parts omitted; parts in morning, afternoon, evening order)

- [ ] Write tests: 11:30 AM → morning, 12:00 PM → afternoon, 4:30 PM → afternoon, 5:00 PM → evening (America/New_York); 11:30 PM New York (04:30 UTC next day) groups under the New York date; parts order and omission.
- [ ] Run `npx vitest run tests/unit/day-parts.test.ts` → FAIL (module missing).
- [ ] Implement.
- [ ] Run → PASS. Commit `feat: group interview times by day and part of day`.

### Task 2: The new picker

**Files:** Modify `src/app/(public)/book/[id]/[key]/booking-picker.tsx`, `src/app/globals.css`; Test `tests/e2e/booking.spec.ts`, `tests/e2e/effects.spec.ts`, `tests/e2e/helpers.ts`

**Interfaces — Consumes:** Task 1. **Produces:** `openDay(page: Page, label: string): Promise<Locator>` in `tests/e2e/helpers.ts` (clicks the day in group "Days", returns the region named `label`).

- [ ] Write the failing e2e test `"times are grouped into a day strip, parts of the day and a ticket"`: team adds 11:00–12:00 and 17:00–18:00 on a test day; the applicant's page has group "Days"; `openDay` → region has headings "Morning" and "Evening" and no "Afternoon"; clicking "5:00 PM" shows "Admit one · Sprout2STEM interview" and the day label; "Pick another" hides it; the "Soonest free time" button shows a ticket; `expectNoA11yViolations`.
- [ ] Run it → FAIL. Switch existing applicant-side tests (booking.spec lines 57, 82, 104, 214; effects.spec line 47) to `openDay`.
- [ ] Implement the picker and CSS (ticket tear line, amber chosen state, `ticket-in` pop under `prefers-reduced-motion: no-preference`).
- [ ] Run `booking.spec.ts` and `effects.spec.ts` on desktop → PASS. Commit `feat: a day strip, parts of the day and a ticket for picking a time`.

### Task 3: Checks and docs

- [ ] `npm run check`; `npx playwright test tests/e2e/booking.spec.ts tests/e2e/effects.spec.ts tests/e2e/a11y.spec.ts tests/e2e/csp.spec.ts tests/e2e/responsive.spec.ts --project=desktop --project=webkit --project=phone --project=iphone`.
- [ ] HANDOVER bullet. Commit `docs: the new time picker`. Ask the owner before deploying (no migration).
