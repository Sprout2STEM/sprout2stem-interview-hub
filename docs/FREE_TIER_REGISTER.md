# Free-Tier Register

**Purpose:** prove (or refuse to claim) that every external service keeps the Interview Hub at **exactly $0**.
**Rule:** a service is integrated for production only when its row says **Compatible**. "Has a free allowance" is never enough on its own.

**Date checked:** 2026-12-04 (all rows) · **Checked by:** Claude (technical lead) · **Re-check:** monthly, and before every cycle.

Evidence levels:

- **Official** — the provider's own pricing page, documentation or terms (read via search results on the date above).
- **Third-party** — blogs, aggregators or community forums. Never sufficient on its own for a "Compatible" verdict.
- **Unconfirmed** — must be confirmed by the account owner (a human) before production use. See `docs/OPERATIONS_RUNBOOK.md` → "Phase 0 owner checks".

> **Important:** no external account has been created, no terms have been accepted, and no payment method has been added by this project. Every "owner check" below must be done by the Sprout2STEM account owner.

## Summary

| Service | Purpose | Verdict today | Integrated in code? |
|---|---|---|---|
| Local PostgreSQL (`embedded-postgres`, open source) | Development and automated tests | **Compatible** — runs on your own computer, no account | Yes |
| Neon Free (via Vercel Marketplace) | PostgreSQL for the hosted demonstration | **In use for the demo** — provisioned by the owner on the free plan with no card (2026-12-05); limits and inactivity behaviour to be recorded from the Neon dashboard | Yes (demo database; connected to the Vercel project's development environment only) |
| Supabase Free | Production PostgreSQL | **Conditional** — no card required and hard limits, but no backups and 7-day inactivity pause | Code is provider-neutral PostgreSQL; nothing Supabase-specific |
| Vercel Hobby | Production hosting | **Owner's decision, confirmation pending** — Hobby can't be billed, but eligibility for a student organization is still unconfirmed in writing (G2) | Public demo deployed on the owner's instruction (2026-12-05); no real data |
| Vercel Schedules (Hobby, beta) | Job runner every 30 minutes | **In use (2026-12-06)** — included in Hobby: at most 5,000 runs per billing period, at most every 15 minutes, 15-minute jitter; over the limit, runs are skipped, not billed (Official: <https://vercel.com/docs/schedules/limits>). Runs count as ordinary function invocations (1,000,000 included). Limits "may change before general availability" | Yes (`vercel.json`, schedule `jobs-tick`) |
| Gmail (organization's Google account) | Sending email over SMTP | **In use (2026-12-06)** — the organization's own free account with an app password; no outside company | Yes (`EMAIL_PROVIDER=smtp`) |
| Netlify Free | Fallback hosting | **Conditional** — current commercial/organizational terms unconfirmed | No deployment made |
| Google public STUN (stun.l.google.com) | Helps browsers find a direct route for the Hub's video call | **In use (2026-12-06)**: public, no account, no cost, no service guarantee. It only sees connection set-up, not audio or video | Yes (`src/components/video-call.tsx`) |
| Open-Meteo (api.open-meteo.com, geocoding-api.open-meteo.com) | Weather and place search for the home page's clock (2026-12-15) | **In use**: free for non-commercial use with no key, no account and no card; data under CC BY 4.0, credited under the clock ("Weather: Open-Meteo"). The Hub caches weather 15 minutes per rounded location and place searches a day, far below the free allowance. If it is down the page shows the time and a clear scene | Yes (`src/lib/sky/weather.ts`, server only) |
| Jitsi (meet.jit.si / 8x8 JaaS) | Embedded video (considered 2026-12-06) | **Not used**: embedding meet.jit.si "is no longer the case" (<https://jitsi.org/jaas/>); the JaaS free Developer plan is 25 monthly active users "for testing and evaluation" (<https://developer.8x8.com/jaas/docs/faq>), and paid plans start at $99/month | No |
| Daily | Embedded video | **Not compatible today** — no hard cap; card requirement contradictory | **Not integrated** |
| LiveKit Cloud Build | Embedded video (alternative) | **Conditional** — no card + hard cap (official), production-use terms unconfirmed, single user | **Not integrated** |
| Google Meet (interviewers' own accounts) | Video fallback | **Compatible** for ≤45-minute interviews — guest-join behaviour must be tested | Yes (links stored by Hub; Meet itself is external) |
| Resend Free | Transactional email | **Conditional** — hard daily/monthly caps (official); card requirement not stated; needs a domain you control | Yes, behind a switch; off by default |
| Gmail SMTP (organization's own Google account) | Email (alternative to Resend) | **Conditional** — Google sending limits; account must use 2-Step Verification and an app password | Yes, behind `EMAIL_PROVIDER=smtp`; off by default |
| Manual email queue (built into the Hub) | Email fallback with no provider | **Compatible** — no external service | Yes |
| GitHub Free (organization) | Source control, automated checks | **Compatible** — no card; default Actions spending limit is $0 | Repository is local only until the owner creates the GitHub organization |
| Cloudflare Turnstile | Bot protection | **Conditional** — believed free with no card; owner to confirm | Not integrated (database rate limiting is used instead) |
| Sentry Developer | Error tracking | **Conditional** — 1 user; card and over-quota behaviour unconfirmed | **Not integrated** (server logs + in-app health page instead) |
| Bitwarden Free organization | Shared credentials for two officers | **Compatible** — 2 users, 2 collections (official) | Not code — operational |

## Details

### Local PostgreSQL — `embedded-postgres` (npm)

1. Card required: No (open-source software on your own machine).
2. Limits: your computer's disk.
3. Hard cap: n/a. 4. At limit: n/a. 5. Can become billable: No.
6. Organizational use permitted: Yes (PostgreSQL License).
7. Member restrictions: none. 8. Handles applicant data: only synthetic data in development.

**Conclusion: Compatible.** Used for development and the automated test suite.

### Supabase Free (production database)

Sources: <https://supabase.com/pricing>, <https://supabase.com/docs/guides/platform/access-control>, <https://supabase.com/docs/guides/database/postgres/roles>

1. Card required: No (Official — Free plan).
2. Limits: 500 MB database, 1 GB file storage, 5 GB egress/month, 2 active free projects (Third-party summaries of the official page; confirm on the pricing page).
3. Hard cap: Free projects are restricted rather than billed; upgrading requires adding a card.
4. At limit: restrictions (exact per-resource behaviour Unconfirmed).
5. Can become billable automatically: No, not without a manual upgrade with a card.
6. Organizational use: no restriction found.
7. Members: unlimited members; the 2-project limit counts against every Owner/Admin across all their organizations (Official access-control docs).
8. Handles applicant data: **Yes, all of it.**

Known gaps: **no backups on Free** and **projects pause after 7 days of inactivity** (Third-party). The Hub ships its own encrypted backup tool (`docs/OPERATIONS_RUNBOOK.md`).

**Conclusion: Conditional — usable once the owner confirms the pricing page and creates the project with no card.**

### Vercel Hobby (hosting)

Sources: <https://vercel.com/docs/plans/hobby>, <https://vercel.com/docs/limits/fair-use-guidelines>, <https://vercel.com/terms>, community thread <https://community.vercel.com/t/vercel-hobby-plan-deployment-blocked-because-commit-author-lacks-access/35446>

1. Card required: No.
2. Limits: published Hobby limits, far above our needs (confirm current figures).
3. Hard cap: Yes — "If you exceed your usage limits on the Hobby plan, you will have to wait until 30 days have passed" (Official).
4. At limit: the feature is unavailable until reset (a mid-cycle outage risk).
5. Can become billable: No (Hobby cannot be billed; upgrading is manual).
6. **Organizational use: UNCERTAIN.** Terms: "personal or non-commercial use"; docs: "non-commercial personal use only"; Vercel may suspend at its discretion (Official). A student organization is non-commercial but arguably not "personal".
7. Members: one member per Hobby team. Private repositories owned by a GitHub organization cannot be deployed (community reports).
8. Handles applicant data: request logs only.

Also: legacy Hobby Cron Jobs run at most **once per day** (Official). The Hub uses Vercel Schedules instead (every 30 minutes; see the table above).

**Conclusion: Blocked.** Do not deploy until the owner receives written confirmation from Vercel support (template in the runbook). Until then the application is deployable but runs locally.

### Netlify Free (fallback hosting)

Sources: <https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/how-credits-work/>, <https://docs.netlify.com/manage/accounts-and-billing/billing/resume-paused-projects/>, <https://www.netlify.com/blog/introducing-netlify-free-plan/>

1. Card required: No (Third-party; confirm).
2. Limits: 300 credits/month; 15 credits per production deploy, 10 per GB-hour compute, 20 per GB bandwidth, 2 per 10k requests (Official).
3. Hard cap: Yes. 4. At limit: **all projects pause** until the next cycle (Official).
5. Can become billable: No on Free.
6. Organizational use: a 2023 announcement allowed commercial projects; current terms Unconfirmed.
7. Members: Unconfirmed. 8. Handles applicant data: request logs only.

2026 community reports describe free projects paused in error after the credit migration (Third-party).

**Conclusion: Conditional fallback** with a production-deploy budget (≤8/month, frozen during interview weeks).

### Daily (embedded video)

Sources: <https://www.daily.co/pricing/video-sdk/>, <https://docs.daily.co/reference/daily-js>, <https://docs.daily.co/docs/experiment-in-the-dashboard>

1. Card required: **Contradictory** — an older Daily developer page says a card is required before minutes can be used; the pricing FAQ and reviews say the free tier needs no card.
2. Limits: 10,000 participant-minutes/month (Official).
3. Hard cap: **No** — the pricing page says there is no hard cap that stops calls (Official).
4. At limit: billed at $0.004 per participant-minute (Official).
5. **Can become billable automatically: Yes, if a card is on file.**
6. Organizational use on the free tier: terms not found.
7. Members: dashboard supports team invites; free-plan limits Unconfirmed.
8. Handles applicant data: live audio/video, display names.

**Conclusion: Not compatible today. Not integrated.** Daily may be reconsidered only if Daily confirms **in writing** that an account with no payment method is blocked (not billed) beyond the allowance.

### LiveKit Cloud — Build plan (embedded video alternative)

Sources: <https://livekit.com/pricing.md>, <https://docs.livekit.io/cloud/quotas-and-limits>

1. Card required: No — "No credit card required" (Official).
2. Limits: 5,000 WebRTC participant-minutes/month; 60 transcode/recording minutes (Official pricing page).
3. Hard cap: **Yes** — "the included allowance acts as a hard cap" (Official).
4. At limit: new sessions fail until the next month.
5. Can become billable: No (Build has no overage).
6. Production/organizational use: **Unconfirmed** — not addressed in the pages read.
7. Members: **team collaboration is not included on Build** (Official matrix) → single user.
8. Handles applicant data: live audio/video, display names.

**Conclusion: Conditional. Not integrated yet.** Integration may start once the owner confirms the production-use terms. The Hub's video budget ledger is already designed to freeze at 80% of 5,000 minutes.

### Google Meet (fallback, interviewers' own Google accounts)

Source: <https://support.google.com/meet/thread/185794599/is-there-a-time-limit-for-meetings-on-the-free-version?hl=en>

1. Card required: No. 2. Limits: group calls (3+ people) on free accounts end at **60 minutes**.
3–5. Hard cap: the call ends; no billing.
6. Organizational use: ordinary use of a personal account.
7. Members: n/a. 8. Applicant data: the live call; the Hub stores only the meeting link (encrypted).

Unconfirmed: whether guests without a Google account can join meetings hosted by free accounts, and whether school-managed accounts may join outside meetings. **Conclusion: Compatible for ≤45-minute interviews; must be tested with real devices before launch.**

### Resend Free (email)

Sources: <https://resend.com/docs/knowledge-base/resend-sending-limits>, <https://resend.com/docs/dashboard/domains/add-a-domain>

1. Card required: **Not stated** — owner to confirm at sign-up.
2. Limits: 100 emails/day and 3,000/month (sent and received count), 3 domains (Official).
3. Hard cap: Yes. 4. At limit: sending pauses. 5. Billable on Free: No.
6. Organizational use: no restriction found. 7. Members: Unconfirmed.
8. Applicant data: email addresses and message contents.

Requires DNS records on a domain Sprout2STEM controls (DKIM TXT at `resend._domainkey`, SPF TXT + MX on the `send` subdomain; DMARC recommended) (Official).

The Hub enforces its own limits below the provider's: **90/day and 2,700/month**, with idempotency keys so retries never send duplicates.

**Conclusion: Conditional. Code integrated behind `EMAIL_PROVIDER=resend`; default is the manual queue.**

### Manual email queue (built in)

No external service. Messages that cannot be sent automatically appear in **Hub → Organization → Email outbox** for a coordinator to send by hand and mark as sent. In development, messages are visible in the same outbox. **Compatible.**

### GitHub Free (organization)

1. No card. 2. Public repositories: free Actions minutes on standard runners; private: 2,000 minutes and 500 MB storage/month. 3–5. Blocked rather than billed (default $0 spending limit). 6. Organizations permitted. 7. Multiple owners supported. 8. No applicant data (only synthetic test data and encrypted backups as workflow artifacts).

**Conclusion: Compatible.** The owner must create the organization; the repository is currently local.

### Cloudflare Turnstile · Sentry Developer · Bitwarden Free

- **Turnstile:** believed free with no card (Third-party). **Not integrated** — the Hub uses database-backed rate limiting, which needs no external service.
- **Sentry Developer:** ~5,000 errors/month, 1 user (Third-party); card and over-quota behaviour Unconfirmed. **Not integrated** — structured server logs and the in-app health page are used instead.
- **Bitwarden Free organization:** 2 users, 2 collections (Official: <https://bitwarden.com/help/courses/password-manager-free-sharing-for-two/>). Operational tool for the two credential holders. **Compatible.**

## Change log

- 2026-12-04 — Register created from provider research carried out the same day.
- 2026-12-05 — Public demonstration deployed to Vercel Hobby on the owner's instruction, with a Neon Free database provisioned by the owner (no card). Vercel's written confirmation (G2) still pending.
- 2026-12-06 — Email switched on for the demo through the organization's Gmail (app password stored by the owner in Vercel). Scheduled jobs switched on with Vercel Schedules every 30 minutes, after checking the Hobby limits page (skipped, not billed, over 5,000 runs).
- 2026-12-05 — Gmail SMTP integrated behind a switch (no new service: it uses the organization's own Google account). Request drafts for the owner checks added in `docs/OWNER_REQUESTS.md`. GitHub Actions workflows added (inactive until the repository is on GitHub).
