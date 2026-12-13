# Interview time picker (design)

Owner's request (2026-12-13): the booking page's "Pick a time" list (a card of time pills per day,
23 pills on a busy day) should be more organized; "use your imagination at its fullest". Approved
from a clickable sketch with "Yes, build it".

## Why

An applicant should find a time that suits them in seconds, without reading every pill, and the page
should stay short however many days the team opens.

## What the applicant sees

- **Soonest time**: "Soonest free time: Sunday, December 13, 10:00 AM", one tap selects it.
- **Day strip**: one card per open day, side by side (swipe on a phone): short weekday, "Dec 13",
  "22 times". The chosen day is amber-edged (`aria-pressed`). The first day is chosen at the start;
  if the chosen day empties after a refresh, the first day is chosen again.
- **The chosen day's times** in a section named by the full day ("Sunday, December 13, 2026"),
  grouped as **Morning** (before 12:00), **Afternoon** (12:00 to 4:59 PM) and **Evening** (5:00 PM
  on), in the chapter's time zone, each with a sun/moon icon and "N free". Empty groups are left out.
  Times sit in an even grid; each still shows "your time …" when the applicant's zone differs.
- **Ticket**: choosing a time shows a ticket ("Admit one · Sprout2STEM interview", the day in the
  serif, "3:00 PM to 3:30 PM, New York time", the length) with a dashed tear line and **Book this
  time** / **Pick another**. Booking then plays the existing bloom and petals.

## Unchanged

Booking, changing and cancelling; "Pick a new time" when changing; the empty state; full times
disappear; reduced motion is still (no new looping motion); the team's pages.

## Approaches considered

1. **Day strip + parts of day + ticket (chosen):** short page, quick to scan, fits the cinema look.
2. **Month calendar + times:** a mostly empty grid when only a few days are open.
3. **Keep every day stacked, just grouped:** still long with many days.

## Builder's calls

- Grouping is a pure function in `src/lib/booking/day-parts.ts` (unit-tested), used by
  `booking-picker.tsx`. Styling by classes only (strict CSP).
- Day buttons carry the full day label for screen readers ("Sunday, December 13, 2026, 22 free
  times"), with the short visual text hidden from them.
- Browser tests open a day through a shared helper before choosing a time.
