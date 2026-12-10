# Known Limitations

Honest list as of 2026-12-06. "By design" items are deliberate rules from the PRD, not gaps.

## Blocked on people, not code

- **The live site is open to real applicants** (since 2026-12-06) on Vercel Hobby, deployed on the owner's instruction before Vercel confirmed in writing that a student organization qualifies (G2). The adviser's approval was recorded on the President's word (signed form kept by the President); the adviser's name can be added under Privacy and launch. Backups of the hosted database run daily on the President's computer (runbook → "Backups"), so they depend on that computer being switched on now and then, and the off-computer copy to Google Drive is manual.
- **No real data until an adult adviser approves** the privacy notices, the parent and guardian process and the retention policy. The notices in the seed are drafts. The database refuses to open a cycle in real-data mode until approval is recorded.
- **Email goes through a regular Gmail account** (the Sprout2STEM Google account, connected 2026-12-06). The Hub caps itself at 90 messages a day, well under Google's own limit, and Gmail may still put first messages in spam until recipients mark them "not spam". There's no Sprout2STEM domain, so mail comes from the gmail.com address. Invented test addresses are never emailed. Messages queued before email was connected stay in Organization → Email outbox as "Send by hand"; they aren't sent automatically.

## Not built (yet)

- **The Hub's video call has no relay server.** Calls connect browser to browser. Some school or office networks block direct connections; there the call can't connect, and the call then suggests the Google Meet backup link. That is why interviewers should still add a Meet link. A free relay (TURN) needs an account with a provider (for example Cloudflare), which the owner would have to create. Daily, LiveKit and Jitsi's hosted JaaS weren't used: none is confirmed $0 for a full recruitment round (JaaS free covers 25 people a month, and the public meet.jit.si no longer allows embedding). Calls are tested in Edge with fake cameras; real devices and Safari still need a try-out before interview day. Free Meet group calls end at 60 minutes, and whether guests without Google accounts, or with school-managed accounts, can join must be tested on real devices (owner check G6).
- **Email delivery tracking.** A message is "sent" when the provider accepts it. Bounces and deliveries are not tracked (no provider webhook).
- **Scheduled jobs run every 30 minutes, not every minute** (Vercel Schedules on Hobby, which also adds up to 15 minutes of random delay). A decision release scheduled for 7:00 PM can go out up to about 45 minutes late, so press **Release now** at the announced time if timing matters. Interview reminders aren't affected.
- **`TOMBSTONE_PEPPER` can't be rotated** (tombstones are one-way hashes of deleted accounts). `FIELD_ENCRYPTION_KEY` rotation is supported (runbook).
- **Per-department panel sizes.** The cycle setting shows "per department (later release)". Every interview uses the cycle's panel size (2).
- **Several chapters in one deployment.** The database isolates chapters and is tested for it, but each deployment serves one chapter (`DEFAULT_CHAPTER_SLUG`); there's no chapter switcher.
- **Time zones on staff pages** use America/New_York (shown on every time). Applicant pages use the chapter's time zone.
- **Application passwords aren't tied to an email address.** Whoever enters a password first can use it, so send each one privately. If someone else used it, turn it off and generate a new one; the team can see who used each password on Application access. Passwords aren't emailed by the Hub; the admin copies the message and sends it.
- **Answers to department questions from the Google Forms** were copied into application form version 3 on 2026-12-09. Questions with a 1 to 10 scale are multiple choice. Anyone who applied before that (on version 2) keeps their version 2 answers.
- **English only.**
- **No CAPTCHA.** Sign-in is protected by per-email and per-client rate limits and the email caps. Cloudflare Turnstile wasn't integrated.
- **Error tracking service.** None (Sentry not confirmed $0). Use server logs and Organization → System and usage.

## Testing gaps

- **Accessibility:** automated axe checks (WCAG 2.2 A/AA rules) pass on 36 pages, and keyboard focus styles are in place. **No manual screen-reader test** (NVDA, VoiceOver, TalkBack) has been done. Automated checks find only part of the possible problems.
- **Browsers:** end-to-end tests run in Microsoft Edge (Chromium) and WebKit (the engine behind Safari and every iPhone browser), at desktop, Android phone (Pixel 7), iPhone 13 and tablet (768 px) sizes. **Firefox** is set up in the suite but can't run on the development computer, because Windows Smart App Control blocks Playwright's unsigned Firefox build; it runs in the GitHub CI workflow once the repository is on GitHub. Real phones haven't been tested; emulation isn't the same as a real device.
- **Device check:** camera, microphone and speaker tests depend on the browser. A school Chromebook policy that blocks the camera shows up only as "blocked".
- **No external security review or penetration test.** See `docs/SECURITY.md` for what the automated authorization tests cover.
- **Load:** not load-tested. Expected use is small (tens of applicants a week), far below the free-tier limits.

## By design

- **Interview recording is opt-in, in the interviewer's browser** (since 2026-12-09, on the owner's instruction; the original plan excluded it). The applicant must agree on their waiting-room page first (`hub.consent_to_recording`, kept as a consent record). Until they do, the database refuses to switch recording on (`hub.call_send` 'state'). Everyone in the call sees a "Recording" label. The host's browser draws the video onto a canvas, mixes the audio and records with MediaRecorder; the file (WebM, about 8 MB a minute, so around 300 MB for 40 minutes) downloads to the host's computer and is never uploaded. The Hub can't delete it, so the team must: the notice drafts promise deletion within 30 days after decisions are released. There is no playback or transcription in the Hub. The approved notices still say interviews are not recorded until the adult adviser approves the 2026-12-2 drafts; under-18 applicants' parents should know before their child agrees.
- **No AI scoring, ranking or automated decisions.** People decide, with written rationale.
- **Retention is report-only until approved.** Automatic deletion exists, but the database refuses to switch a rule on until the adult adviser's approval is recorded, and a Super Admin then turns rules on one at a time. Every run is logged.
- **Guardian acknowledgment does not verify legal guardianship.** It records that someone with the guardian's link typed a name and confirmed.
- **Under-13 applicants:** nothing is stored and they can't apply through the Hub.
- **Panel size is the round's "Interviewers per panel" setting** (1–4; default 2). Admission waits until that many assigned interviewers are present, and an override is logged with a written reason and notifies the President. **The live round runs with one interviewer** (the President's decision on 2026-12-06, with the admin account given the Interviewer role so it can be booked). Two interviewers is the usual safeguarding practice with under-18 applicants. The approved parent notice still promises two interviewers ("never interviewed one-on-one") until the adult adviser approves the drafted version 2026-12-2 under Privacy and launch. Parents who already acknowledged the old notice should be told.
