# Interview Booking Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Applicants pick an interview time right after applying; emails carry the time and call link; reminders an hour before.
**Architecture:** Migration 0016 adds `hub.interview_slots`, `open_requests.booking_hash`, `open_calls.starts_at/ends_at` and SECURITY DEFINER functions (team: admin session; applicant: booking key hash; jobs: reminders). Booking sets the time on the request's call; the call link refuses "Ask to join" earlier than 10 minutes before. Pages: `/admin/times`, `/book/[id]/[key]`; request page and list show the time.
**Tech Stack:** as the Hub (Next.js 16.5, PostgreSQL 17, Vitest, Playwright).
**Spec:** `docs/superpowers/specs/2026-12-11-interview-booking-design.md`

## Global Constraints
- Chapter time zone `hub.chapters.timezone`; slots stored as timestamptz.
- Lengths 15/20/30/45/60 (default 30); book from now+2h to now+28d; change/cancel until 2h before; join from 10 min before.
- Booking key = HMAC(SESSION_PEPPER, "booking:" + request id); DB stores HMAC(SESSION_PEPPER, "booking-hash:" + key).
- Cancelling a booking ends its call (a new booking makes a new call link).
- Reminder window: start within 90 minutes, once (`reminded_at`).

## Review Focus
1. Two applicants book the same slot at the same moment → one wins, the other sees "That time was just taken."
2. A slot the team removes while an applicant's page is open → booking it says it's gone.
3. Daylight-saving changes → times entered as New York wall-clock stay correct (SQL `at time zone`).
4. A request sent before this feature → **Send booking link** sets the key and emails it.
5. Booking page opened after the interview time → shows it as past, offers nothing to change.

### Task 1: migration 0016 + `tests/db/booking.test.ts` (RED → GREEN, full vitest green), commit.
### Task 2: `src/lib/booking/{keys,time}.ts` (+ unit tests), templates, actions (`src/app/admin/(main)/times/actions.ts`, `src/app/book/actions.ts`), apply action change, job reminders, call page start time; typecheck/lint; commit.
### Task 3: pages (`/admin/times`, `/book/[id]/[key]`, request page/list, admin nav); typecheck/lint; commit.
### Task 4: `tests/e2e/booking.spec.ts`, update open-request.spec for the redirect, docs; all suites green; commit.
### Task 5: live with the owner's OK (backup, migrate 0016, merge, deploy, check).
