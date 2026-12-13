# Handover

For whoever looks after the Interview Hub next: an officer, the next technical lead, or the adult adviser. Read this first, then the documents it points to.

## Since 2026-12-11: no accounts, one form, one admin password

On the owner's decision (sign-in kept failing), the site no longer has accounts. Design: [docs/superpowers/specs/2026-12-11-open-interview-requests-design.md](superpowers/specs/2026-12-11-open-interview-requests-design.md).

- **Applicants** go to `/apply`: an age question (under 13 is turned away and nothing is stored), then one form with their details, the department, when they're free, the shared questions and that department's questions from the open round's published application form. They get a reference (S2S-####) on screen. Nothing is emailed to them.
- **Every request is emailed** to the Sprout2STEM Gmail (`ADMIN_EMAIL`, else `SMTP_USER`) and to the team notification addresses, with every answer.
- **The team reads requests at `/admin`** with one shared password. The first visit emails a setup code to the Sprout2STEM Gmail; then the password is chosen. It is saved (scrypt hash) in `hub_auth.admin_password` and stays until changed (Settings, or "Forgot the password?", which emails a code to the same Gmail). A browser stays signed in for 30 days. `/admin` lists requests (New / All), shows each one, marks it handled, and deletes it.
- **Removed from the site:** sign-in, sign-up, forgot password, the applicant portal and the whole staff hub (`/hub`), with redirects from the old addresses. The database still holds everything from before (accounts, applications, interviews, scorecards); nothing was deleted. Migration `0014_open_requests.sql` adds the new tables and functions.
- **Interview calls (2026-12-11):** on a request in `/admin`, **Start interview call** opens a Google Meet-style video call in the Hub. The team member types their name once and clicks **Join now**; **Call details** (ⓘ) has the applicant's link (**Copy link**, or **Email it** from the Sprout2STEM Gmail) and an optional backup Google Meet link. The applicant opens the link, clicks **Ask to join**, and waits until someone clicks **Admit** (or **Deny**). Up to 4 people; video goes straight between the browsers (nothing passes through or is stored on the Hub); **End call for everyone** (⋮) closes the call and the link. Migration `0015_open_calls.sql`. Design: [docs/superpowers/specs/2026-12-11-meet-style-interview-calls-design.md](superpowers/specs/2026-12-11-meet-style-interview-calls-design.md).
- **Interview booking (2026-12-11):** the team adds open times under **Interview times** in `/admin` (a block such as 4:00–6:00 PM split into 30-minute slots, in New York time). Right after sending a request, the applicant lands on their own booking page (`/book/<request>/<key>`, also emailed to them) and picks a free time (every free time shows until it starts: owner's decision, migration 0017_booking_until_start.sql). Booking sets the time on the request's interview call and emails the applicant (time, join link, Add to Google Calendar, change/cancel link) and the team; reminders go to both about an hour before (job runner). The applicant can change or cancel until the interview starts; the call link opens 10 minutes before. The request page shows the time with **Join call**, **Cancel booking**, or **Send booking link** for requests from before booking. Migration `0016_interview_booking.sql` (`hub.booking_slots`; `hub.interview_slots` is the old staff hub's table). Design: [docs/superpowers/specs/2026-12-11-interview-booking-design.md](superpowers/specs/2026-12-11-interview-booking-design.md).
- **Scorecards and decisions (2026-12-12):** each request page in `/admin` lists the department's interview questions (its kit) and has **Your scorecard**: the interviewer types their name, picks a level 1–4 for each criterion of the department's rubric (each level's description is shown), adds optional notes, a recommendation and a summary, and saves a draft or submits. One scorecard per name (ignoring capitals); saving again updates it. Submitted scorecards show side by side with averages. Once the round's minimum interviewers (`cycles.min_interviewers`, 2) have submitted, **Decision** opens: Accept, Waitlist or Not this time, an optional note, **Preview email**, then **Send decision**, which emails the applicant (a copy to the guardian if under 18), marks the request handled and locks its scorecards. Sending is final; to correct one, email the applicant from Gmail. The request list shows **Scores** and **Decision**. A department without a rubric says so and can't be scored. Migration `0018_scorecards_and_decisions.sql` (`hub.open_scorecards`, `hub.open_criterion_scores`, `hub.open_decisions`; the old `hub.scorecards`/`hub.decisions` belong to the account-based staff hub). Design: [docs/superpowers/specs/2026-12-12-scorecards-and-decisions-design.md](superpowers/specs/2026-12-12-scorecards-and-decisions-design.md).
- **Garden effects (2026-12-12, owner: "ADD THEM ALL"):** a flower grows once beside "Your interview is booked" right after booking; the booking page shows the applicant's own progress plant (seed → bloom, "You are here"); just-added interview times sprout into the list; scorecard levels fill green when chosen and a submitted scorecard gets a leaf check; a sent decision blooms once; department leaves sway on hover; headings on applicant pages get a hand-drawn underline the first time they're seen; a few seeds drift up the home panel once; pages fade into each other (React `<ViewTransition>`, `src/components/page-fade.tsx`); and the home panel dresses for the season (frost, blossoms, sun, leaves; `src/lib/season.ts`). Nothing loops, and reduced motion turns every animation off. Migration `0019_garden_effects.sql` adds `hub.booking_heard_back` and `hub.admin_recent_slots`. Plan: [docs/superpowers/plans/2026-12-12-garden-effects.md](superpowers/plans/2026-12-12-garden-effects.md).
- **The cinema look (2026-12-12, from the owner's cinema skill zip):** the skill is a method for cinematic video shots (agree a picture first, slow camera with parallax, lit haze never black, one accent colour, thin bright edges, leader-line callouts, pop-ins with a little overshoot, end on stillness), translated to the web with no paid generation. The Hub is now a night documentary: a dark teal-black scene lit by a warm amber lamp from the upper left (beams, haze, drifting dust, faint grain, a vignette; `src/components/scene.tsx`), Cormorant Garamond titles over Manrope text, and amber as the one accent (main buttons). The home page is two approved frames: **the hero shot**, the sprout as a lit object with leader-line callouts for the four chapters (Roots · I, Leaves · II, Stem · III, Bud · IV; `src/components/cinema/hero-plant.tsx`), a slow push-in and pointer/scroll parallax; and **the rail**, where scrolling slides the four chapters sideways and lights each in turn (`rail.tsx`; a plain list on phones and with reduced motion). Physics: dust motes pushed by the pointer and gusted by fast scrolling (`src/components/fx/dust.tsx`), department cards that tilt toward the pointer on springs and a main button that leans toward it (`springs.tsx`, `src/lib/spring.ts`), and a burst of petals that fly up, fall with gravity and air drag, sway, bounce and fade after booking and after a decision (`src/components/fx/petals.tsx`, `src/lib/petals.ts`). Slide motion: pages slide forward (deeper) or back (up) like a camera moving between scenes (`page-fade.tsx`, links tagged with `transitionTypes`), the applicant's name on a request arrives as a broadcast lower third, and admin panels rise in one after another. The call screens keep the Google Meet look and get no dust. Reduced motion turns everything into still frames. No migration. Plan and shot brief: [docs/superpowers/plans/2026-12-12-cinema-hub.md](superpowers/plans/2026-12-12-cinema-hub.md).
- **Overlapping times and out-of-date pages (2026-12-11):** adding interview times that run into ones already on the list names the times in the way. A form sent from a page opened before an update (Next.js answers 409, "Server Action not found") now says "This page is out of date… Reload the page" in place (`src/lib/forms/friendly-action.ts`); other buttons get a styled reload page (`src/app/error.tsx`, `src/components/error-screen.tsx`) instead of Next.js's crash screen.
- **The greenhouse field-journal look (2026-12-12, replaced the same day by the cinema look above):** the owner asked for something aesthetic and imaginative after a dark neon look (too much) and a plain professional one (too bland). The Hub is now a field journal: a pale mint page ruled with a faint lab-notebook grid, white cards, Alegreya headings over Alegreya Sans text, chlorophyll green for buttons and links. The home page opens with a pine-green panel whose bottom is a growth plate (`src/components/growth-plate.tsx`): four line-drawn plants on one ground line, seed to sprout to sapling to bloom, one for each step of the round. They grow in once as the page opens, the only motion on the site, and are simply grown with reduced motion. Sunflower yellow is kept for the bloom and that panel's button. Departments show as pressed-leaf specimens. Tokens and contrast figures are in `src/app/globals.css`; `tests/e2e/look.spec.ts` pins the look. The call screens keep the Google Meet look. (Earlier the same week: the dark look's plan is [docs/superpowers/plans/2026-12-11-sprout2stem-look.md](superpowers/plans/2026-12-11-sprout2stem-look.md).)
- **Still to do:** the privacy notices still describe accounts and the old video calls; update their wording with the adult adviser.

The sections below describe the Hub before this change. Read them for the database, email, backups and jobs, which work as before.

## Where things stood (2026-12-06)

- The whole recruitment flow is built and tested locally with **synthetic data**: applications, screening, scheduling, interviews with the two-interviewer waiting room, independent scorecards, deliberation, decisions and offers, notifications, reports, organization admin, privacy requests and encrypted backups.
- **Live site: https://sprout2stem-interview-hub.vercel.app**, on the team's Vercel Hobby plan with a free Neon database the owner created. No payment method was added anywhere; total cost so far $0. **The demonstration data was removed on 2026-12-06** (`npm run demo:remove`). Only the two real admin accounts remain, plus the organization's setup: privacy notices, the question bank, and the "Spring 2027 recruitment" round as an unapproved draft. The departments are Sprout2STEM's real ones (Computer Science, Science, Math, Marketing; set 2026-12-06). Each has its own interview kit, rubric and department question, and they appear in application form version 2. The President or coordinator can add, rename, remove and restore departments under Cycles and settings → Departments. The banner says it isn't open to real applicants yet; it disappears when the President switches to real data after the adviser's approval (runbook → "Opening to real applicants"). Sign-in is email + password, then a 1-minute emailed code. The admin account (the organization's own Gmail; roles Super Admin and coordinator since 2026-12-06, so it can use every admin page: interview requests, applicants, cycles, the application form, departments and organization settings) and the President account use the owners' real addresses: they set a password with "Forgot your password?", and the live site does not ask for an authenticator (two-step sign-in was switched off on the owner's decision; see SECURITY.md). Copy everything in `.local/` (`hosted-secrets.env`, the backup private key, the authenticator QR codes and recovery codes) into the password manager.
- **Email is connected (2026-12-06):** the live site sends through the Sprout2STEM Gmail account (`EMAIL_PROVIDER=smtp`, with an app password stored only in Vercel as the sensitive `SMTP_PASSWORD`). A real verification code was sent and accepted by Gmail. Invented test addresses (`@demo.sprout2stem.test`, example domains) are never emailed; those messages show as cancelled in the outbox. To change the app password, see the runbook (Email).
- **Daily encrypted backups** of the live database run on the President's computer (Windows task "Sprout2STEM Hub backup", 6:00 PM, keeps 30 days in `.local\backups\`). The first restore drill passed on 2026-12-06. The backup private key must move from `.local\backup-private-key.txt` into the password manager (runbook → "Backups").
- **One interviewer per panel** on the live round (owner's decision, 2026-12-06). The admin account has the Interviewer role and can add availability and be booked. Site wording follows the setting. Updated privacy notices (version 2026-12-2: one interviewer, the Hub's own video, the real contact email instead of a placeholder) are drafts waiting for the adult adviser's approval under Privacy and launch.
- **Meetings without booking (2026-12-09):** on **Meetings**, the President or coordinator picks an applicant and clicks **Start meeting**. The applicant is emailed and joins from **Join your interview now**. They can agree to recording in the waiting room. The interviewer then has **Start recording**, and the file downloads to their computer when they stop.
- **Department forms and application passwords (2026-12-09).** The departments are Computer Science, Science, Math, Marketing, Engineering and Robotics (Engineering and Robotics added with their own interview kits and rubrics). Application form version 3 has the shared questions plus a section per department, taken from the department Google Forms (Computer Science, Math "Presentation Specialist", Engineering, Robotics), a new Science section, and Marketing's two questions. Applying now needs an **application password**: in **Recruitment → Application access** the President or coordinator picks a department, clicks **Generate application password**, and copies the ready-made message (link + password) to the applicant. Each password works for one person, for one department, and stops after submitting. Every application has an **Applicant ID** (S2S-0001…). On submission the team's notification addresses get an email (name, ID, grade, department, link). **Application responses** lists answers by department, and interview pages show the answers next to the call. Outcomes still go through Deliberation and Decisions. **On the live site passwords are switched off** (owner's decision, 2026-12-09): anyone can start an application and choose their department. Passwords can still be generated, and switched back on under **Who can apply** on the same page. The database is Neon's free Postgres, the same PostgreSQL that Supabase runs; nothing needs to move to Supabase.
- **Scheduled jobs run every 30 minutes** on Vercel Schedules (free on Hobby; `vercel.json`): reminders, assignment emails, overdue-scorecard reminders, scheduled releases, the daily retention report and the email queue. Check with `vercel schedules executions list jobs-tick`.
- Tests: `npm test` (134 database, security and unit tests) and `npm run test:e2e` (61 browser tests in Edge and WebKit/Safari, at desktop, Android phone, iPhone and tablet sizes; 2 skipped by design) pass (2026-12-09). `npm run lint`, `npm run typecheck` and `npm run build` are clean.

## Blockers (need a person, not code)

1. **Adult adviser review:** give the adviser `docs/ADVISER_REVIEW.md` (a plain-language packet with a sign-off page). Record the approval in Organization → Privacy and launch. Required before any real applicant data.
2. **Hosting:** written confirmation from Vercel that a student organization's non-commercial tool may use Hobby (owner check G2), or confirmed Netlify Free terms. The site is already online on the owner's instruction; real applicant data should wait for this confirmation. The message to send is drafted in `docs/OWNER_REQUESTS.md`.
3. **Email for sign-in:** done with the organization's own Google account (`EMAIL_PROVIDER=smtp`, 2026-12-06). A domain plus Resend (G3) stays optional, for mail from a Sprout2STEM address instead of gmail.com.
4. **Accounts and ownership:** create the GitHub organization with two owners and push the repository; set up the Bitwarden Free organization for the two credential holders; create the Supabase Free project with no card. Each with at least two officers able to recover it.
5. **Meet guest test (G6):** an interviewer's free Google account hosts a test meeting; join it from a personal Gmail, from no Google account, and from a school-managed account.
6. **Optional, for embedded video later (G1):** Daily's written confirmation that usage without a card is blocked, not billed, or LiveKit's production-use terms for the Build plan (drafts in `docs/OWNER_REQUESTS.md`).

## Run it

```
npm install
cp .env.example .env.local
npm run dev
```

Open http://localhost:3000. On first run it creates a local database and fills it with invented people. The accounts are listed in `.local/demo-accounts.txt`: for example `priya@demo.sprout2stem.test` is the President, `noah@…` and `maya@…` are interviewers, and `casey@…` and `devon@…` are applicants. Every demo account uses the password `sprout-demo-2026`, and codes appear on screen locally. Leaders also need an authenticator code: `npm run dev:totp -- priya@demo.sprout2stem.test`.

| Command | What it does |
|---|---|
| `npm run dev` | Local database, migrations, synthetic seed (first run), Next.js, jobs every minute |
| `npm test` | Database, security and unit tests (temporary database) |
| `npm run test:e2e` | Browser tests against a production build (own database, port 3100). Uses Microsoft Edge on Windows plus WebKit (`npx playwright install webkit` once). Firefox runs where Windows allows it (`PW_FIREFOX=1`, or CI). One engine only: `npx playwright test --project=desktop` |
| `npm run lint` / `npm run typecheck` / `npm run build` | Static checks and a production build |
| `npm run db:reset` | Wipe and re-create the local database |
| `npm run jobs:tick` | Run the job runner once |
| `npm run backup:keygen` / `backup:create` / `backup:restore` | Encrypted backups (runbook) |
| `npm run db:set-role-passwords` | Production setup: new runtime database passwords |
| `npm run keys:rotate-field` | Re-encrypt stored fields after changing `FIELD_ENCRYPTION_KEY` (runbook) |

## Map of the code

- `db/migrations/`: the schema, security rules and workflows (most of the important logic lives here). See `docs/DATABASE.md`.
- `src/app/(public)`, `src/app/(applicant)/portal`, `src/app/hub`: pages for the public, applicants and staff.
- `src/lib/db/context.ts`: how every request talks to the database as a limited role.
- `src/proxy.ts`, `src/lib/csp.ts`: the Content Security Policy on every page.
- `src/lib/auth/`: sign-in codes, sessions, authenticator, viewer and role checks.
- `src/lib/jobs/tick.ts`, `src/lib/email/`: background jobs and email.
- `scripts/`: local database, seed, backups, end-to-end server.
- `tests/db`, `tests/unit`, `tests/e2e`: tests. `.github/workflows/`: CI and the scheduled job runner (inactive until the repository is on GitHub).

## Documents

| Document | For |
|---|---|
| `docs/ARCHITECTURE.md` | How the pieces fit |
| `docs/SECURITY.md` | Protections, what was tested, what wasn't |
| `docs/DATABASE.md` | Roles, tables, rules |
| `docs/DEPLOYMENT.md` | How to go live once the blockers clear |
| `docs/OPERATIONS_RUNBOOK.md` | Each cycle, backups, restores, incidents, owner checks G1–G8 |
| `docs/FREE_TIER_REGISTER.md` | Proof (or not) that each service is $0 |
| `docs/KNOWN_LIMITATIONS.md` | What's missing or untested |
| `docs/IMPLEMENTATION_CHECKLIST.md` | What was built against the PRD |
| `docs/ADVISER_REVIEW.md` | The packet for the adult adviser to review and sign |
| `docs/OWNER_REQUESTS.md` | Messages to send to Vercel, Daily, LiveKit and Resend for the owner checks |

## Rules to keep

- **$0 only.** Never add a payment card, start a trial that needs one, or turn on paid overages. Re-check the Free-Tier Register before each cycle.
- **No real data in development or tests.** Use the synthetic seed.
- **No AI scoring or automated decisions.** Interviews are recorded only if the applicant agrees, and only in the interviewer's browser (SECURITY.md).
- **Never commit** `.env.local`, backups, keys or anything from `.local/`.
- **Schema changes are new migration files.** Never edit one that has run on a real database.
- **Security rules live in the database.** If a page needs data it can't get, change a policy or definer function in a new migration and add a test in `tests/db`. Don't use a privileged connection from the app.

## Suggested next steps

1. Clear the blockers above, starting with the adviser review and the hosting confirmation.
2. Do a manual screen-reader pass (NVDA on Windows, VoiceOver on iPhone) of the applicant flow.
3. Test on real phones (an iPhone and an Android phone, including a school Chromebook if applicants use them). Firefox runs in CI once the repository is on GitHub.
4. Once hosting is confirmed, run the full deployment checklist, then a restore drill into a temporary project (G8) before opening applications.
