# Known Limitations

Honest list as of 2026-12-05. "By design" items are deliberate rules from the PRD, not gaps.

## Blocked on people, not code

- **Not deployed.** No hosting provider is confirmed as $0 and allowed for a student organization (Vercel Hobby needs written confirmation; Netlify's terms are unconfirmed). The Hub runs locally with synthetic data. See `docs/DEPLOYMENT.md`.
- **No real data until an adult adviser approves** the privacy notices, the parent and guardian process and the retention policy. The notices in the seed are drafts. The database refuses to open a cycle in real-data mode until approval is recorded.
- **Production sign-in needs an email provider.** Sign-in codes are never stored in plain text, so they can't go through the manual outbox. Until Resend (or another no-card provider) is set up on a domain Sprout2STEM controls, only the local development mode, which shows codes on screen, can sign anyone in.

## Not built (yet)

- **Embedded video** (Daily or LiveKit). Neither is confirmed $0 for this use. Interviews use Google Meet links behind the Hub's waiting room. Free Meet group calls end at 60 minutes, and whether guests without Google accounts, or with school-managed accounts, can join must be tested on real devices (owner check G6).
- **Gmail sending fallback.** Only `manual` and `resend` email providers exist.
- **Email delivery tracking.** A message is "sent" when the provider accepts it. Bounces and deliveries are not tracked (no provider webhook).
- **Production job scheduling** isn't configured. Options and costs are in `docs/DEPLOYMENT.md`. Until one is chosen, reminders and scheduled releases happen only when someone presses "Run jobs now" or "Release now".
- **Content Security Policy header.** Other security headers are set; a nonce-based CSP is recommended before real data.
- **Key rotation** for `FIELD_ENCRYPTION_KEY` and `TOMBSTONE_PEPPER` (needs a re-encryption script).
- **Per-department panel sizes.** The cycle setting shows "per department (later release)". Every interview uses the cycle's panel size (2).
- **Several chapters in one deployment.** The database isolates chapters and is tested for it, but each deployment serves one chapter (`DEFAULT_CHAPTER_SLUG`); there's no chapter switcher.
- **Time zones on staff pages** use America/New_York (shown on every time). Applicant pages use the chapter's time zone.
- **English only.**
- **No CAPTCHA.** Sign-in is protected by per-email and per-client rate limits and the email caps. Cloudflare Turnstile wasn't integrated.
- **Error tracking service.** None (Sentry not confirmed $0). Use server logs and Organization → System and usage.

## Testing gaps

- **Accessibility:** automated axe checks (WCAG 2.2 A/AA rules) pass on 33 pages, and keyboard focus styles are in place. **No manual screen-reader test** (NVDA, VoiceOver, TalkBack) has been done. Automated checks find only part of the possible problems.
- **Browsers:** end-to-end tests run in Microsoft Edge (Chromium), at desktop, phone (Pixel 7 emulation) and tablet (768 px) sizes. Firefox and Safari, and real phones, haven't been tested.
- **Device check:** camera, microphone and speaker tests depend on the browser. A school Chromebook policy that blocks the camera shows up only as "blocked".
- **No external security review or penetration test.** See `docs/SECURITY.md` for what the automated authorization tests cover.
- **Load:** not load-tested. Expected use is small (tens of applicants a week), far below the free-tier limits.

## By design

- **No recording**, playback or transcription of interviews.
- **No AI scoring, ranking or automated decisions.** People decide, with written rationale.
- **Retention is report-only** until the adviser approves automatic deletion.
- **Guardian acknowledgment does not verify legal guardianship.** It records that someone with the guardian's link typed a name and confirmed.
- **Under-13 applicants:** nothing is stored and they can't apply through the Hub.
- **Two assigned interviewers** must be present before admission. An override is possible, but it is logged with a written reason and the President is notified.
