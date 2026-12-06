# Operations Runbook

For the President, the Recruitment Coordinator and the technical lead. Each section is a checklist. When a step mentions a command, run it on an officer's own computer from the project folder.

## Phase 0: owner checks (before any real use)

Only an account owner can do these. Record each answer, with a screenshot or the support email, in `docs/FREE_TIER_REGISTER.md`. Never add a payment method to pass a check.

| # | Check | If it passes | If it fails |
|---|---|---|---|
| G1 | Daily works with no card on file and confirms **in writing** that usage past the free minutes is blocked, not billed. G1b: LiveKit confirms its Build plan may be used for this purpose | Embedded video can be considered (it isn't built yet) | Keep Google Meet (current) |
| G2 | Vercel confirms in writing that a non-commercial student organization tool qualifies for Hobby | Deploy to Vercel Hobby | Netlify Free, once its terms are confirmed. Otherwise stay local |
| G3 | DNS access to Sprout2STEM's domain, and Resend signs up with no card | Turn on `EMAIL_PROVIDER=resend` | Gmail sending from the organization's account (not built yet; sign-in in production needs email) |
| G4 | Supabase's scheduler (pg_cron) works on the free plan | Call the tick endpoint from the database | GitHub Actions or an officer's computer (see `docs/DEPLOYMENT.md`) |
| G5 | Sentry needs no card and drops events over the limit | Optional error tracking | Logs and the in-app health page (current) |
| G6 | Meet guests can join from a personal Gmail, from no Google account, and from a school-managed account | Online interviews as designed | Recommend personal devices or in-person interviews |
| G7 | The Hub's custom database roles connect through the Supabase pooler with row-level security still enforced | Use the pooler | Direct connections with a low connection limit |
| G8 | A restore drill works into a temporary third Supabase project | Use it for drills | Restore into a local encrypted database (`npm run dev` database), then delete it |

Also before real use:

- [ ] An adult adviser has reviewed and approved the privacy notices, the parent and guardian process, and the retention policy. The President records this in Organization → Privacy and launch.
- [ ] The two credential holders share a password manager collection.
- [ ] The GitHub organization exists with two owners, and the repository is pushed there.

## Each cycle

**Six weeks before applications open**
- [ ] Re-check the Free-Tier Register (prices and terms change).
- [ ] Organization → Members and roles: remove last cycle's leavers, invite new staff. Every leader sets up their authenticator.
- [ ] Hub → Kits and rubrics: review questions and rubric levels, then publish.
- [ ] Hub → Cycles and forms → New cycle: dates, departments (tracks), capacity, panel size (keep 2), form questions. Publish the form.

**Before opening**
- [ ] Approve the privacy notices for the cycle (Organization → Privacy and launch).
- [ ] The President approves the cycle. The database refuses to open it otherwise.
- [ ] Run a backup and a restore drill (below).
- [ ] Interviewers enter availability. The coordinator generates slots (Scheduling).

**During interviews**
- [ ] Check Organization → Email outbox every day if email is manual.
- [ ] Check Organization → System and usage: jobs ran in the last hour, the email budget, overdue scorecards.
- [ ] Watch for override alerts (an applicant admitted with fewer than two interviewers). The President follows up on every one.

**Decisions**
- [ ] Deliberation: every applicant has two submitted scorecards, a proposal and a written rationale.
- [ ] The President finalizes, then schedules a release time announced in advance (Decisions). At that time, check the batch says "released", or press **Release now**.
- [ ] Track offer responses and the waitlist.

**After the cycle**
- [ ] Organization → Data requests: handle pending deletion requests.
- [ ] Review the retention report. It's report-only until the adviser approves automatic deletion.
- [ ] Final backup, stored as below.

## Backups

The database provider's free plan has no backups, so the Hub makes its own.

**Make a backup** (weekly during a cycle, and before any migration):

1. On the officer's computer, `.env.local` contains `DATABASE_URL_BACKUP` (the read-only backup role) and `BACKUP_AGE_RECIPIENTS` (public keys only).
2. `npm run backup:create -- <folder>` writes `hub-backup-<time>.age` and a manifest (table names, row counts, checksums; no data).
3. Store the `.age` file in two places the officers control (for example the organization's Google Drive and an external drive). It's encrypted, but still treat it as sensitive. **Never commit it to GitHub.**
4. The System and usage page shows the last backup.

**Keep the tombstone list current.** When a deletion is executed after a backup was taken, that backup still contains the person. Organization → Data requests → **Download tombstone list** (President or Super Admin) gives one-way hashes with no personal data. Download it after every deletion and before any restore, and keep it next to the backups.

## Restore (and restore drill)

A drill uses a scratch database and synthetic data where possible. It proves the keys and the process work. Run one before every cycle. Never say backups work until a drill has passed.

1. Create the target: a temporary database (G8), or locally `npm run db:reset` with `.env.local` pointing at the local database.
2. Migrate the target to the same level as the backup: `npm run db:migrate`. The restore refuses a mismatch.
3. Get the private key from the password manager into a file **outside the project folder**, for example on an encrypted USB drive.
4. Run `npm run backup:restore -- <backup.age> <identity-file> [tombstones.txt]`. It uses `DATABASE_URL_ADMIN` as the target and `TOMBSTONE_PEPPER` to re-apply deletions.
5. The script checks every table's checksum, replaces the target's contents in one transaction, then re-deletes every person with a tombstone in the backup, the target or your list.
6. Check: sign in as a staff member on the restored copy, open a few applications, compare row counts with the manifest, and confirm deleted applicants are absent.
7. Securely delete the identity file, and drop the temporary database after a drill.

Technical notes: the restore loads tables with `session_replication_role = replica` so foreign keys and triggers don't fire mid-load, then switches back. That needs the admin connection; it's why restores never run from the app. The backup role can read everything but write nothing.

## Keys and secrets

- **Rotating `SESSION_PEPPER`** signs everyone out. Do it after any suspected leak.
- **Rotating runtime database passwords:** `npm run db:set-role-passwords`, update hosting, redeploy.
- **Never rotate `FIELD_ENCRYPTION_KEY` or `TOMBSTONE_PEPPER` casually.** Encrypted fields and tombstones depend on them. Rotation needs a migration script (not built).
- **When a key holder leaves:** change passwords they knew, rotate the database passwords and session pepper, generate a new backup key pair, and keep the old private key until the old backups expire.

## Staff access

- **New staff:** Organization → Members and roles → invite (email plus role, and a department for leads and interviewers). They sign in, accept the confidentiality agreement, and leaders set up the authenticator.
- **Lost authenticator:** the person uses a recovery code. If those are lost too, the President (or a Super Admin) confirms who they are by a channel other than email, then uses **Reset authenticator** on Members and roles. That removes the authenticator, signs the person out everywhere, and logs the reset. They set up a new one at their next sign-in. Nobody can reset their own, so a President who loses theirs needs a Super Admin; give a second trusted officer the Super Admin role for this.
- **Leaving staff:** deactivate (Members and roles). Their submitted scorecards remain, and their sessions end.
- **Temporary access to evaluations** (for example the coordinator during a dispute): the President grants it with an end date, and it's logged.

## Email

- **Manual mode:** Organization → Email outbox lists each message with recipient and text. Send it from the organization's account, then mark it sent. Don't send the same message twice.
- **Resend mode:** messages send automatically within the daily cap (90). If the cap is reached, non-urgent messages wait until tomorrow. Sign-in codes keep a reserve of 30.
- A message marked "failed" is retried later with the same idempotency key, so it can't arrive twice.

## Interview day problems

| Problem | What to do |
|---|---|
| Only one interviewer has arrived | Wait up to 10 minutes. Ask the coordinator to find a substitute (Scheduling shows who's free). Overriding is a last resort: it requires a written reason and the President is notified |
| Applicant can't see the Meet link | They see it only after admission. Check the interviewer page shows them "Waiting", then admit |
| Applicant can't use camera or mic | Device check page; offer audio-only or reschedule as in-person |
| Meet ends at 60 minutes | Interviews are 45 minutes or less; start a new Meet link if needed and update it in the Hub |
| Applicant no-show | Mark attendance on the interview page after 15 minutes |

## Suspected data exposure

1. **Contain:** deactivate the affected staff account or rotate the leaked secret. If a database password leaked, run `db:set-role-passwords`.
2. **Preserve:** don't delete logs. Export the activity log for the period (Organization → Activity log).
3. **Tell** the President, the adult adviser and, if a minor's data may be involved, involve the adviser in deciding how to inform the applicant and their parent or guardian.
4. **Write down** what happened, what data, who was affected, and what changed. Keep it with the cycle records.

## Monthly checks

- [ ] `npm audit` (dependencies) and update anything with a known vulnerability.
- [ ] Free-Tier Register re-check.
- [ ] Supabase project activity (free projects pause after 7 days without activity; a weekly sign-in or job tick keeps it awake).
- [ ] The last backup is less than a week old during a cycle.
