# Interview booking: applicants pick a time

Date: 2026-12-11. Owner: the President (chapter admin). Status: approved by the owner on 2026-12-11.

## Why

Interview calls work (2026-12-11), but nothing tells the applicant when to join: the call link exists only once a team member is already in the call. The owner wants applicants to **pick an interview time themselves, right after applying**, and to be told the time and their link, like a booking page.

## Goals

- The team adds open interview times in `/admin`.
- Right after sending a request, the applicant picks one of the free times on their own booking page.
- The applicant gets an email with the date, time, call link and a link to change or cancel; the team gets an email too.
- A reminder email to the applicant (and the team) about an hour before.
- The applicant's call link says when the interview starts and lets them ask to join from 10 minutes before.
- The team sees each booked time on the request and in the request list, and joins from the request.

## Non-goals

- No per-interviewer calendars or availability (the team shares one admin password; slots belong to the chapter).
- No Google Calendar or Outlook sync; emails include an "Add to Google Calendar" link instead.
- No text messages.

## Anti-goals

- Two applicants booked into the same time.
- An applicant (or anyone) seeing other applicants' names or bookings.
- An applicant getting into the call early, before the 10-minute window, or after the team ended it.

## Approaches

1. **Built into the Hub, on top of the interview calls (chosen).** One place for the request, the time, the emails and the call.
2. Google Calendar booking pages or Calendly: rejected. They send their own emails and their own Meet or Zoom links, not the Hub call with its waiting room; Calendly's free plan allows one kind of appointment.

## Design

### Times are in the chapter's time zone

Everything is stored as exact moments; the team enters and sees times in the chapter's time zone (`hub.chapters.timezone`, America/New_York). The booking page also shows each time in the applicant's own time zone when it differs.

### Team: "Interview times" (`/admin/times`, a new link in the admin header)

- **Add times:** date, from, to, and length (15, 20, 30, 45 or 60 minutes; default 30). "Mon Dec 15, 4:00–6:00 PM, 30 minutes" adds 4:00, 4:30, 5:00 and 5:30. Times overlapping an existing slot are skipped (and the page says how many).
- **The list:** upcoming days, each slot shown as **Free** (with **Remove**) or **Booked: Robin T.** (link to the request, and **Cancel booking**, which frees the slot and emails the applicant to pick another time).
- Past slots aren't shown.

### Applicant: booking page (`/book/<requestId>/<key>`)

- After **Send request**, the applicant lands on their booking page instead of the thank-you page (the reference number is shown at the top).
- **Not booked yet:** "Pick a time for your interview": free slots from 2 hours from now up to 4 weeks ahead, grouped by day, as buttons. Choosing one shows "Book Mon, Dec 15, 4:00–4:30 PM?" with **Book this time**.
- **Booked:** "Your interview: Monday, December 15, 4:00–4:30 PM (New York time)", **Join your interview** (opens the call link), **Add to Google Calendar**, and, until 2 hours before, **Change time** and **Cancel**.
- **No free times:** "No interview times are free right now. Check back here later: the link is in your email."
- Someone took the time first: "That time was just taken. Pick another."
- The key is HMAC(SESSION_PEPPER, "booking:" + request id); the database stores its hash on the request and checks it.

### Booking creates the call

- Booking (or changing) sets the time on the request's interview call (`hub.open_calls.starts_at`/`ends_at`), creating the call if needed. The call link is the same one as today (`/call/<id>/<key>`).
- **Before the start (more than 10 minutes):** the call link page says "Your interview starts at 4:00 PM (New York time)" and can't be joined yet; the database refuses an early "Ask to join".
- The team can join any time: the request page shows "Interview: Mon, Dec 15, 4:00 PM" with **Join call** (it replaces **Start interview call** once a call exists).
- Cancelling a booking keeps the call but clears its time, so the link can't be joined until a new time is booked.

### Emails (all from the Sprout2STEM Gmail)

1. **To the applicant, when the request is sent:** "We got your request (S2S-0042). Pick your interview time: <booking link>". This is new: until now nothing was emailed to applicants.
2. **To the applicant, when booked or changed:** date, time (New York, plus their time if different), **Join your interview** link, Add to Google Calendar link, change/cancel link.
3. **To the team** (the Gmail and the notification addresses): booked, changed or cancelled, with the applicant's name and a link to the request.
4. **Reminders about an hour before** (the job runner runs every 30 minutes, so 30–90 minutes before): to the applicant (time and link) and to the team.
5. **To the applicant, when the team cancels their booking:** "Please pick a new time" with the booking link.

### Requests from before this change

Their request page gets **Send booking link**, which emails that applicant email 1 (once a minute at most).

### Storage (migration `0016_interview_booking.sql`)

- `hub.interview_slots`: id, chapter_id, starts_at, ends_at, request_id (unique when set; booked), booked_at, reminded_at, created_at; no overlapping slots (exclusion constraint on the time range).
- `hub.open_requests.booking_hash` (hash of the booking key).
- `hub.open_calls.starts_at`, `ends_at`.
- SECURITY DEFINER functions, as before: team ones check the admin session (`admin_add_slots`, `admin_list_slots`, `admin_remove_slot`, `admin_cancel_booking`, `admin_set_booking_hash`); applicant ones check the booking key hash (`booking_info`, `booking_free_slots`, `book_slot`, `cancel_booking`); `hub.applicant_ask_to_join` refuses more than 10 minutes before `starts_at`; the job runner reads due reminders and marks them sent (`due_interview_reminders`, `mark_reminded`).
- Booking locks the slot row, so two applicants can't book the same time; one booking per request.

### Spam

The request form already allows 5 requests per device per hour, and the Hub sends at most 90 emails a day. Email 1 goes only to the address typed in the form, once per request.

## Calls made without the owner (can be changed)

- Slot lengths 15–60 minutes, default 30; one interview per slot.
- Booking from 2 hours ahead up to 4 weeks ahead; changing or cancelling up to 2 hours before.
- Joining opens 10 minutes before the start; the team can join any time.
- Reminders about an hour before, to the applicant and the team.
- "Add to Google Calendar" link instead of calendar attachments.
- Team cancels a booking → the applicant is asked to pick a new time.

## Tests

- Database: no double booking (two at once), only the right booking key works, no other applicant's names, early "Ask to join" refused, changing and cancelling free the old slot, overlapping slots skipped, reminders only once.
- Browser: team adds times → applicant applies and books → confirmation shows the time → the team sees "Booked: …" and the time on the request → an early call link shows the start time → change and cancel; booking page accessibility and phone size.
