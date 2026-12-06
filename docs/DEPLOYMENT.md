# Deployment

**Current status (2026-12-06): live at https://sprout2stem-interview-hub.vercel.app with the demonstration data removed and the round in draft, not yet open to real applicants** (data mode still synthetic until the adviser's approval). Deployed on the owner's instruction to the team's Vercel Hobby plan with a free Neon database from the Vercel Marketplace. Vercel's written confirmation of Hobby eligibility (G2) is still outstanding, so that risk was accepted by the owner. Email sends through the Sprout2STEM Gmail account (since 2026-12-06). The full real-data production setup below has **not** been done: no adviser approval and no backups yet.

## What production needs

| Need | Choice | Status |
|---|---|---|
| Node.js host for a Next.js 16 app (Node 22.12+) | Vercel Hobby, or Netlify Free as fallback | **Blocked** until Vercel confirms in writing that a student organization's non-commercial tool qualifies for Hobby (or Netlify's terms are confirmed) |
| PostgreSQL 15+ with custom roles and RLS | Supabase Free (no card) | Conditional: the owner confirms the plan page and creates the project with no card |
| Email for sign-in codes | Resend Free (`EMAIL_PROVIDER=resend`), or the organization's own Google account (`EMAIL_PROVIDER=smtp`) | Resend: needs a domain Sprout2STEM controls and confirmation that no card is needed. Gmail: needs only the organization's Google account with 2-Step Verification |
| Scheduler for the job runner | Vercel Schedules every 30 minutes (`vercel.json`); see "Job runner in production" below | In use on the hosted demonstration |
| Video | Google Meet links from interviewers' own accounts | Ready; test guest joining on real devices before launch |

**Do not start production until the adult adviser has approved the privacy notices, the guardian process and the retention policy.** The launch gate in the database also refuses to open a cycle in real-data mode until that approval is recorded (Organization → Privacy and launch).

## One-time setup (owner, step by step)

These steps need account access only the owner has. Never add a payment method. If any sign-up asks for one, stop and record it in the Free-Tier Register.

1. **Password manager.** Create the shared collection for the two credential holders (Bitwarden Free organization). Everything generated below goes there.
2. **Secrets.** On an officer's computer, generate each secret with:
   ```
   node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
   ```
   Do this for `SESSION_PEPPER`, `FIELD_ENCRYPTION_KEY`, `TOMBSTONE_PEPPER` and `JOBS_TICK_SECRET`. Store two copies. Losing `FIELD_ENCRYPTION_KEY` or `TOMBSTONE_PEPPER` cannot be undone.
3. **Backup keys.** `npm run backup:keygen` prints an age key pair once (nothing is saved). Store the **private** key in the password manager's shared collection and on paper in a sealed envelope held by the adult adviser. Put only the **public** key (`age1…`) in `BACKUP_AGE_RECIPIENTS` on the computer that makes backups. Several public keys can be listed, comma-separated, if more than one key pair is used.
4. **Database.**
   1. Create a Supabase project on the Free plan. Choose a strong database password and store it.
   2. On an officer's computer, set `DATABASE_URL_ADMIN` to the project's direct connection string (the `postgres` user, port 5432, `?sslmode=require`) in a local `.env.local` that is never committed.
   3. Run `npm run db:migrate`. Migration 0001 creates the roles. If the provider doesn't allow creating a `BYPASSRLS` role, the migration stops with an error. Record that before trying anything else, because it affects backups only.
   4. Run `npm run db:set-role-passwords`. It prints one connection string per runtime role. To use the transaction pooler, set `ROLE_URL_HOST`/`ROLE_URL_PORT` (and `ROLE_USER_SUFFIX=.<project-ref>` if the pooler expects it) before running it, and set `DATABASE_POOLER_MODE=true` in hosting.
   5. **Don't** run `npm run db:seed` against production. It refuses when `APP_ENV=production`.
5. **Organization record.** Ask the technical lead to insert the organization, chapter, departments and the first President account (a short SQL script run with the admin URL; the seed script shows the shape). Then the President signs in, sets up the authenticator and invites everyone else from Organization → Members and roles.
6. **Email.** Create the Resend account (no card), add the sending domain, add the DNS records Resend lists (DKIM, SPF and MX on the `send` subdomain, DMARC recommended), wait for verification, create an API key with sending access only, and set `EMAIL_PROVIDER=resend`, `RESEND_API_KEY`, `EMAIL_FROM` and `EMAIL_REPLY_TO`.

   **Or, without a domain:** use the organization's own Google account (never a personal one). Turn on 2-Step Verification, create an app password (Google Account → Security → App passwords), and set `EMAIL_PROVIDER=smtp`, `SMTP_USER` (the account address), `SMTP_PASSWORD` (the app password) and `EMAIL_FROM` (the same address, for example `Sprout2STEM Recruitment <your-organization-account@gmail.com>`). `SMTP_HOST`, `SMTP_PORT` and `SMTP_SECURE` default to Gmail's settings. Keep `EMAIL_DAILY_LIMIT` at 90 or lower, well under Google's own sending limit.
7. **Hosting** (only after written confirmation). Import the GitHub repository into the host, set the environment variables below, deploy, and attach the domain.

## Environment variables (production)

| Variable | Value |
|---|---|
| `APP_ENV` | `production` (turns on secure cookies and refuses placeholder secrets) |
| `APP_BASE_URL` | `https://<your hub domain>` |
| `DEFAULT_CHAPTER_SLUG` | the chapter slug |
| `DATABASE_URL_AUTH`, `_APPLICANT`, `_STAFF`, `_JOBS` | from `db:set-role-passwords` |
| `DATABASE_POOLER_MODE` | `true` with a transaction pooler |
| `SESSION_PEPPER`, `FIELD_ENCRYPTION_KEY`, `TOMBSTONE_PEPPER`, `JOBS_TICK_SECRET` | generated above |
| `EMAIL_PROVIDER`, `RESEND_API_KEY` or `SMTP_USER` + `SMTP_PASSWORD`, `EMAIL_FROM`, `EMAIL_REPLY_TO` | from step 6 |
| `FIELD_ENCRYPTION_KEY_PREVIOUS` | normally unset; only during a key rotation (runbook → "Keys and secrets") |
| `EMAIL_DAILY_LIMIT`, `EMAIL_MONTHLY_LIMIT` | `90`, `2700` (below Resend's 100/3,000 and Gmail's daily limit) |
| `VIDEO_PROVIDER` | `meet` |

**Never set** `DATABASE_URL_ADMIN`, `DATABASE_URL_BACKUP`, `DEV_SHOW_SIGNIN_CODES` or any age private key in the hosting environment. No variable may start with `NEXT_PUBLIC_`.

## Job runner in production

Jobs must run every few minutes for reminders and the email queue. Releases also need jobs: a release scheduled for 7:00 PM happens at the first tick after 7:00 PM. The President can always press **Release now** at the announced time instead.

**In use (since 2026-12-06): Vercel Schedules.** `vercel.json` declares the schedule `jobs-tick`, which sends `POST /api/internal/tick` every 30 minutes with `Authorization: Bearer $CRON_SECRET`. `CRON_SECRET` is a random sensitive Production variable, separate from `JOBS_TICK_SECRET`. It's free on Hobby: at most 5,000 runs per billing period and at most every 15 minutes. Every 30 minutes is about 1,490 runs a month. Over the limit, Vercel skips runs until the next period; it doesn't bill (<https://vercel.com/docs/schedules/limits>). Hobby adds up to 15 minutes of random delay to each run. Every 30 minutes still never misses the "in about an hour" interview reminder, and it lets the free Neon database sleep between runs. Check runs with `vercel schedules executions list jobs-tick`.

Other options, all $0 if used as described:

| Option | Cadence | Notes |
|---|---|---|
| GitHub Actions scheduled workflow calling `POST /api/internal/tick` with the bearer secret | every 15–30 min | Public repository: Actions minutes are free. Private repository: each run bills at least 1 minute against 2,000 free minutes per month. Every 30 minutes is about 1,440 runs, and the default $0 spending limit blocks runs (no bill) if the allowance runs out. GitHub may delay scheduled runs at busy times |
| Supabase scheduler (`pg_cron` + `pg_net`) calling the tick endpoint | every 5 min | Only if owner check G4 confirms both extensions work on the free plan. Not set up yet |
| Officer's computer: `npm run jobs:tick` in a loop or Task Scheduler during interview weeks | every 5 min | No external service. Needs the jobs connection string on that computer |
| Organization → System and usage → **Run jobs now** | manual | Always available to the President and coordinator |
| Vercel Cron Jobs (legacy) on Hobby | once a day | Not enough on its own; replaced by Vercel Schedules above |

The GitHub option is ready in `.github/workflows/jobs-tick.yml`. It is manual-only until you add the `HUB_URL` and `JOBS_TICK_SECRET` repository secrets and uncomment its `schedule`, so it uses no minutes before deployment.

## Automated checks on GitHub

Once the repository is on GitHub, `.github/workflows/ci.yml` runs the typecheck, lint, database and unit tests and a production build on every push to `main`, and the browser tests (Chromium, WebKit, Firefox, phone and tablet sizes) on pull requests and manual runs. It uses only synthetic data and placeholder settings. The actions it uses are pinned to exact versions. Free on public repositories; on a private repository it counts against the 2,000 free minutes (estimated 10–15 minutes for a full run; check the first one), and the organization's default /usr/bin/bash spending limit stops runs rather than billing.

## After every deploy

1. `GET /api/health` returns `{"ok":true}`, and a page response has a `Content-Security-Policy` header that includes `upgrade-insecure-requests` (only added when `APP_ENV=production`). The browser console shows no "Content Security Policy" errors.
2. Sign in as a staff member: the email code arrives and the authenticator step is required.
3. Organization → System and usage: jobs ran, the email budget shows sensible numbers, and the last backup is recent.
4. Open a synthetic test application in a separate test chapter, or check in a preview deployment against a non-production database. **Never test with real applicant data.**

## Rolling back

- **App:** redeploy the previous build from the host's deployment list (both Vercel and Netlify keep earlier builds).
- **Database:** migrations only move forward. If a migration is wrong, write a new one that fixes it. If data is damaged, restore the latest encrypted backup (runbook → "Restore"), then re-apply deletions made after that backup using the tombstone list.

## Hosted public demonstration (synthetic data)

A way to show the Hub online before the blockers clear. It's the production build with all production protections (secure cookies, Content Security Policy, two-step sign-in for leaders), plus one demo-only behaviour: the invented `@demo.sprout2stem.test` accounts can't receive email, so **their sign-in codes are shown on screen**, and only while the database says the Hub is in synthetic-data mode. Real addresses always get their code by email. Switching the data mode to real (which needs the adviser's approval) stops this immediately. Pages also send `X-Robots-Tag: noindex` so the demo stays out of search results. Anyone with the link can sign in as an applicant or interviewer of the invented data; leaders also need the authenticator code.

1. `vercel link` the project (Hobby plan; it can't be billed).
2. Create a free Neon database from the Vercel Marketplace, connected to the **development** environment only, so the owner password never reaches the live site:
   ```
   vercel install neon --name sprout2stem-hub-db --meta region=iad1 -e development --no-env-pull
   ```
   Pick the free plan if asked, and accept Neon's terms yourself. Never add a card.
3. Pull the owner connection to a file outside the project: `vercel env pull <path>/neon.env --environment development --yes`.
4. `npm run hosted:setup -- --owner-env <path>/neon.env` (migrations, role passwords, secrets in `.local/hosted-secrets.env`, demo data, Production environment variables). Then delete `neon.env`.
5. `vercel deploy --prod`.
6. Email through the organization's Gmail: turn on 2-Step Verification on that Google account and create an app password at https://myaccount.google.com/apppasswords. In the project folder, the owner runs `vercel env add SMTP_PASSWORD --environment production --sensitive` and pastes it at the prompt (never in chat or a file). Then set `SMTP_USER` (the Gmail address), `EMAIL_FROM` (`Sprout2STEM Recruitment <that address>`) and `EMAIL_PROVIDER=smtp` with `vercel env add <NAME> --environment production --no-sensitive --force --value <value>`, and deploy again. Without `SMTP_PASSWORD`, `EMAIL_PROVIDER=smtp` stops the site from starting, so set it first.

7. Before launch, remove the demonstration: pull the owner connection to a file outside the project (step 3), then `npm run demo:remove -- --owner-env <file>` (a dry run that lists what would go), then the same with `--yes` and `--support-contact <the organization's address>`. Delete the file afterwards. Set `DEMO_SHOW_SIGNIN_CODES=false` in Production and deploy. Done on 2026-12-06. To bring a demonstration back, use a separate database and project; never re-seed the live one.

## Running without a host (local mode)

```
npm install
cp .env.example .env.local
npm run dev
```

Open http://localhost:3000. Everything works with synthetic data: sign-in codes appear on screen, emails wait in the outbox, and jobs run every minute. This is how the Hub is demonstrated and tested until the hosting blockers are cleared.
