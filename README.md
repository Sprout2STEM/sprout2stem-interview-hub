# Sprout2STEM Interview Hub

Recruitment platform for Sprout2STEM, a student-led STEM organization. It covers the whole round: applications, screening, interview scheduling, structured interviews with independent scorecards, deliberation, decisions and offers, plus the privacy and admin tools around them. Every external service must cost exactly $0.

> **Status:** public demonstration with invented data at https://sprout2stem-interview-hub.vercel.app; also runs locally. Don't enter real personal information until an adult adviser has approved the privacy process. See [docs/HANDOVER.md](docs/HANDOVER.md).

## Quick start

Requires Node.js 22.12 or newer. No Docker or accounts needed. The database runs locally.

```
npm install
cp .env.example .env.local
npm run dev
```

Open http://localhost:3000. Demo accounts are listed in `.local/demo-accounts.txt` after the first run. Sign-in codes are shown on screen in development.

## Checks

```
npm run typecheck
npm run lint
npm test            # database, security and unit tests
npm run test:e2e    # browser tests against a production build
npm run build
```

## Documentation

- [Handover](docs/HANDOVER.md): start here, including current blockers
- [Adviser review packet](docs/ADVISER_REVIEW.md) · [Owner request drafts](docs/OWNER_REQUESTS.md)
- [Architecture](docs/ARCHITECTURE.md) · [Database](docs/DATABASE.md) · [Security](docs/SECURITY.md)
- [Deployment](docs/DEPLOYMENT.md) · [Operations runbook](docs/OPERATIONS_RUNBOOK.md)
- [Free-tier register](docs/FREE_TIER_REGISTER.md) · [Known limitations](docs/KNOWN_LIMITATIONS.md) · [Implementation checklist](docs/IMPLEMENTATION_CHECKLIST.md)

## Principles

- People make every decision. No AI scoring, ranking or automated admissions.
- Interviews aren't recorded.
- Applicants under 13 can't apply, and nothing about them is stored.
- Access rules are enforced by the database itself, not only by the pages.
