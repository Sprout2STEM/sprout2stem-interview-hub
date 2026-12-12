# Garden Effects Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add the ten effects the owner approved ("ADD THEM ALL", 2026-12-12) to the field-journal look, without making the site busy.

**Architecture:** Effects that answer a person's action (booking bloom, new times sprouting in, scorecard fill and leaf check, decision bloom) render only right after that action. Ambient touches play once (floating seeds, ink underlines when a heading is first seen) or on hover (leaf sway). Page fades use React 19.3's `<ViewTransition>` keyed by path in the layouts. The seasonal panel is static decoration chosen by month. Two additive definer functions in migration 0019 tell the booking page whether the applicant has heard back and the times page which slots were just added.

**Global constraints:** nothing loops forever; every keyframe animation is finite; with reduced motion there are no keyframe animations and everything shows in its final state; decorations are `aria-hidden`; no inline `style=` (view-transition names are set in CSS); the call screens keep the Meet look.

**Spec:** the owner's list in chat (2026-12-12): 1 booking bloom, 2 the applicant's own plant, 3 new times sprout in, 4 scorecard fill + leaf check, 5 decision bloom, 6 leaves sway, 7 pen-drawn underlines, 8 floating seeds, 9 smooth page changes, 10 seasonal panel.

## Review Focus

- Reduced motion on: no keyframe animations anywhere, underlines and plants fully drawn. (`look.spec`)
- A page reload long after booking or deciding: no bloom replays. (bloom only for the client's own action, or a decision sent in the last 15 seconds)
- Browsers without View Transitions (Firefox, older Safari): navigation works normally. (full e2e on WebKit)
- The times page reloaded later: the sprout-in highlight is gone (only slots created in the last 30 seconds).
- Season boundaries in the chapter's time zone. (unit test)

### Task 1: Migration 0019 — `hub.booking_heard_back(p_request uuid, p_hash text) → boolean`, `hub.admin_recent_slots(p_hash text) → table(id uuid)` (created in the last 30 seconds). DB tests first.
### Task 2: Applicant — `MyProgress` strip on the booking page (`aria-current="step"` on the current stage), `BookingBloom` after a successful booking. e2e first.
### Task 3: Team — `.sprout-in` on just-added times, `.level-tile` fill, `.leaf-check` on submit, `.decision-bloom` for a decision sent in the last 15 seconds. e2e first.
### Task 4: Touches — `Ink` underline (IntersectionObserver sets `data-drawn`), seeds in the home panel (`seed-drift`, once), leaf sway (hover), `PageFade` (`<ViewTransition key={pathname}>`, `page-fade` class), `season(date, tz)` + `SeasonDecor`. Tests first; update `look.spec` for the new finite animations.
### Task 5: Full check, screenshots, docs, commit; ask the owner to OK the live migration and deploy.
