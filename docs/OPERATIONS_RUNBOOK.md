# Operations Runbook

For the President, the Recruitment Coordinator and the technical lead. Each section is a checklist. When a step mentions a command, run it on an officer's own computer from the project folder.

## Phase 0: owner checks (before any real use)

Only an account owner can do these. Ready-to-send messages for G1–G3 are in `docs/OWNER_REQUESTS.md`. Record each answer, with a screenshot or the support email, in `docs/FREE_TIER_REGISTER.md`. Never add a payment method to pass a check.

| # | Check | If it passes | If it fails |
|---|---|---|---|
| G1 | Daily works with no card on file and confirms **in writing** that usage past the free minutes is blocked, not billed. G1b: LiveKit confirms its Build plan may be used for this purpose | Embedded video can be considered (it isn't built yet) | Keep Google Meet (current) |
| G2 | Vercel confirms in writing that a non-commercial student organization tool qualifies for Hobby | Deploy to Vercel Hobby | Netlify Free, once its terms are confirmed. Otherwise stay local |
| G3 | DNS access to Sprout2STEM's domain, and Resend signs up with no card | Turn on `EMAIL_PROVIDER=resend` | Send through the organization's own Google account: `EMAIL_PROVIDER=smtp` (see `docs/DEPLOYMENT.md`) |
| G4 | Supabase's scheduler (pg_cron) works on the free plan | Call the tick endpoint from the database | GitHub Actions or an officer's computer (see `docs/DEPLOYMENT.md`) |
| G5 | Sentry needs no card and drops events over the limit | Optional error tracking | Logs and the in-app health page (current) |
| G6 | Meet guests can join from a personal Gmail, from no Google account, and from a school-managed account | Online interviews as designed | Recommend personal devices or in-person interviews |
| G7 | The Hub's custom database roles connect through the Supabase pooler with row-level security still enforced | Use the pooler | Direct connections with a low connection limit |
| G8 | A restore drill works into a temporary third Supabase project | Use it for drills | Restore into a local encrypted database (`npm run dev` database), then delete it |

Also before real use:

- [ ] An adult adviser has reviewed and signed `docs/ADVISER_REVIEW.md` (privacy notices, the parent and guardian process, who sees what, retention). The President records it in Organization → Privacy and launch.
- [ ] The two credential holders share a password manager collection.
- [ ] The GitHub organization exists with two owners, and the repository is pushed there.

## Opening to real applicants

**Done on 2026-12-06** (steps 1–3 and 5, on the President's instruction; the round is open until 31 January 2027). Still to do: step 4 (invite interviewers: each needs their own account, because the waiting room needs two different interviewers) and step 6 (a test application). For a future round, in order:

1. The adult adviser reviews and signs `docs/ADVISER_REVIEW.md`.
2. Encrypted daily backups and a first restore drill: done on 2026-12-06 (see "Backups" below). Move the backup private key into the password manager first.
3. The President signs in and opens **Organization → Privacy and launch**:
   - **Record the adult adviser's approval** (their name, and where the signed review is kept).
   - **Privacy notices:** **Mark as adviser-approved** on each of the three.
   - **Data mode:** **Real data**, then **Change data mode**. The "not open yet" banner disappears.
4. **Members and roles:** invite the real interviewers, department leads and coordinator. Each leader sets up their authenticator.
5. **Cycles and settings → Spring 2027 recruitment:** set the real dates and "when applicants will hear back", check the departments, edit the application form (**Application form**), then the President approves the round and opens it.
6. Send one test application and one interview request from a personal address, then withdraw and delete it (Organization → Data requests).

## Each cycle

**Six weeks before applications open**
- [ ] Re-check the Free-Tier Register (prices and terms change).
- [ ] Organization → Members and roles: remove last cycle's leavers, invite new staff. Every leader sets up their authenticator.
- [ ] Hub → Cycles and forms → Departments: rename, add or remove departments for this year. A department can't be removed while applicants in an open round have chosen it, and removed ones can be restored.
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
- [ ] Review the retention report (Organization → System and usage). Rules stay report-only until the adviser's approval is recorded and a Super Admin turns each one on (Organization → Privacy and launch → Retention). Active rules delete once a day and each run is logged.
- [ ] Final backup, stored as below.

## Giving someone an application password

1. **Recruitment → Application access.** Choose the department, optionally type who it's for, choose how long it works, and click **Generate application password**.
2. Click **Copy message** and send it to the applicant (text, email, Discord). The password is shown only once; if it's lost, click **Turn off** next to it and generate a new one.
3. They enter it at `/apply`, create their account (or sign in), and fill in that department's form. When they submit, the team's notification addresses get an email, and the answers appear under **Application responses**.
4. A password works for one person. "Already been used" means someone else used it: generate a new one. To let anyone apply without a password, use **Who can apply** on the same page.

## Backups

The database provider's free plan has no backups, so the Hub makes its own.

**What's running now (since 2026-12-06):** a Windows scheduled task on the President's computer, **"Sprout2STEM Hub backup"**, backs up the live database every day at 6:00 PM. If the computer is off at that time, it runs as soon as it's back on.
- **Where:** `C:\Interview Platform\.local\backups\` (`hub-backup-<time>.age` plus a manifest). Each run is logged in `backup.log` there and appears on Organization → System and usage.
- **Settings:** `.local\hosted-backup.env` holds the read-only backup connection, the job-runner connection and the public key. It's git-ignored and never committed.
- **Retention:** each run deletes this tool's backups older than 30 days from that folder (`--keep-days 30`).
- **Run it by hand:** Task Scheduler → right-click the task → **Run**, or `npm.cmd run -s backup:create -- .local\backups --env .local\hosted-backup.env --keep-days 30`.
- **Stop it:** Task Scheduler → delete the task, or `Unregister-ScheduledTask -TaskName "Sprout2STEM Hub backup"`.
- **Private key:** it was written once to `.local\backup-private-key.txt` (`npm run backup:keygen -- --out <file>`, which never prints it). Copy it into the password manager and a sealed paper copy for the adviser, then delete the file: a key stored next to the backups protects nothing.
- **Off-computer copy:** copy the newest `.age` file to the organization's Google Drive each week. It's encrypted, so this is safe. Delete copies older than 30 days there too.
- **First restore drill:** passed on 2026-12-06. The live backup was decrypted into a temporary database, and all 68 tables' row counts matched the manifest.

**Make a backup by hand** (also before any migration):

1. On the officer's computer, `.env.local` contains `DATABASE_URL_BACKUP` (the read-only backup role) and `BACKUP_AGE_RECIPIENTS` (public keys only).
2. `npm run backup:create -- <folder>` writes `hub-backup-<time>.age` and a manifest (table names, row counts, checksums; no data).
3. Store the `.age` file in two places the officers control (for example the organization's Google Drive and an external drive). It's encrypted, but still treat it as sensitive. **Never commit it to GitHub.**
4. The System and usage page shows the last backup.
5. **Delete backups more than 30 days old** from both places. The privacy notice promises this; change the notice first if you change the period.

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
- **Rotating `FIELD_ENCRYPTION_KEY`** (if it may have leaked, or when a key holder leaves), with no downtime:
  1. Generate a new key. In hosting, set `FIELD_ENCRYPTION_KEY_PREVIOUS` to the old key and `FIELD_ENCRYPTION_KEY` to the new one, then redeploy. The Hub now writes with the new key and reads both.
  2. On an officer's computer with the same two keys and `DATABASE_URL_ADMIN`: `npm run keys:rotate-field -- --dry-run`, then `npm run keys:rotate-field`. It re-encrypts every stored value in one transaction and refuses to change anything if a value can't be read with either key. It's safe to run again.
  3. Remove `FIELD_ENCRYPTION_KEY_PREVIOUS` from hosting and redeploy. Keep the old key in the password manager until backups made before the rotation have been deleted (30 days); restoring one of them needs the old key set as `FIELD_ENCRYPTION_KEY_PREVIOUS`.
- **`TOMBSTONE_PEPPER` can't be rotated.** Tombstones are one-way hashes of accounts that no longer exist, so they can't be recomputed. A leaked pepper only lets someone check whether a specific account ID they already know was deleted. Keep it in two places.
- **When a key holder leaves:** change passwords they knew, rotate the database passwords and session pepper, generate a new backup key pair, and keep the old private key until the old backups expire.

## The /admin password (since 2026-12-11)

- **First time:** open `/admin`, click **Email me a setup code**, open the Sprout2STEM Gmail, type the code (it lasts 10 minutes), then choose the password twice. Tick **Show passwords** to check it before saving. That browser is signed in for 30 days.
- **Forgot it:** on `/admin`, click **Forgot the password?** and do the same. Every browser that used the old password is signed out.
- **Change it** (for example when someone leaves the team): `/admin` → **Settings** → current password, then the new one twice. Other browsers are signed out; yours stays signed in.
- **Codes don't arrive:** codes go to `ADMIN_EMAIL` (else `SMTP_USER`). If the Gmail's own password was changed, Google cancels the app password and nothing sends: see "Email" below.

## Interview times and booking (since 2026-12-11)

1. `/admin` → **Interview times** → choose a day, from, to and length → **Add times**. Overlapping or past times are skipped.
2. Applicants pick a time right after sending their request (and from the link in their email). You get an email for each booking, change and cancellation, and a reminder about an hour before.
3. The request shows the time. At the time, click **Join call** and admit them.
4. **Cancel booking** (on the request or on Interview times) frees the time and emails the applicant to pick another. **Remove** deletes a free time.
5. Requests sent before booking existed: open the request and click **Send booking link**.

## Interview calls (since 2026-12-11)

1. Open the request in `/admin` and click **Start interview call**. Allow the camera and microphone, type your name, click **Join now**.
2. Click **Call details** (ⓘ, bottom right): **Copy link** and send it yourself, or **Email it** to the applicant.
3. When "<name> wants to join" appears, click **Admit** (or **Deny**). Up to 4 people in a call; other team members can join the same call from the same request.
4. **If the video won't connect** (some school or office networks block direct video): create a Google Meet link and paste it under **Backup Google Meet link** in Call details. The applicant sees it while waiting and if the video can't connect.
5. Finish with ⋮ → **End call for everyone**. The link stops working. Leaving with the red button keeps the call open for the others.

## Staff access (before 2026-12-11; the staff hub is no longer on the site)

- **New staff:** Organization → Members and roles → invite (email plus role, and a department for leads and interviewers). They sign in, accept the confidentiality agreement, and leaders set up the authenticator.
- **Lost authenticator:** the person uses a recovery code. If those are lost too, the President (or a Super Admin) confirms who they are by a channel other than email, then uses **Reset authenticator** on Members and roles. That removes the authenticator, signs the person out everywhere, and logs the reset. They set up a new one at their next sign-in. Nobody can reset their own, so a President who loses theirs needs a Super Admin; give a second trusted officer the Super Admin role for this.
- **Leaving staff:** deactivate (Members and roles). Their submitted scorecards remain, and their sessions end.
- **Temporary access to evaluations** (for example the coordinator during a dispute): the President grants it with an end date, and it's logged.

## Email

- **Manual mode:** Organization → Email outbox lists each message with recipient and text. Send it from the organization's account, then mark it sent. Don't send the same message twice.
- **Resend mode:** messages send automatically within the daily cap (90). If the cap is reached, non-urgent messages wait until tomorrow. Sign-in codes keep a reserve of 30. A retried message carries the same idempotency key, so Resend never delivers it twice.
- **Organization Gmail mode (`smtp`):** the same caps (stay under Google's own daily sending limit). SMTP has no idempotency key, so a message is retried only when Google certainly didn't take it (couldn't connect, or a temporary refusal before sending). Anything uncertain, such as a connection dropped mid-message, is marked **failed** for a person to check in the outbox (look in the account's Sent folder) instead of risking a duplicate.
- A message marked "failed" after three attempts, or a permanent refusal, stays failed. Check the address and resend by hand if needed.
- **Scheduled jobs** run every 30 minutes (Vercel Schedules, `jobs-tick`). To see recent runs: `vercel schedules executions list jobs-tick --since 1d`. To pause them: `vercel schedules disable jobs-tick` (and `enable` to resume). To replace `CRON_SECRET`: add a new random value with `vercel env add CRON_SECRET --environment production --sensitive --force`, then `vercel deploy --prod`. "Run jobs now" in Organization → System and usage always works too.
- **Invented test addresses** (`@demo.sprout2stem.test`, example.org and other reserved test domains) are never sent to in Resend or Gmail mode. Those messages show as **cancelled** with the reason. That's expected.
- **Changing the Gmail app password** (for example if it may have leaked, or the account password changed, which revokes app passwords): create a new app password, then in the project folder run `vercel env add SMTP_PASSWORD --environment production --sensitive --force`, paste it at the prompt, run `vercel deploy --prod`, and remove the old app password in the Google account. If every code says "We couldn't send the email right now", this is the first thing to check.

## Changing a privacy notice

Approved notices are kept unchanged for the record. To change the wording:

1. Write the new text and get the adult adviser's review.
2. Add it as a new version for each affected audience (`applicant`, `teen`, `guardian`), using the database's SQL editor (Supabase dashboard → SQL editor) or `DATABASE_URL_ADMIN` locally:
   ```sql
   insert into hub.privacy_notices (chapter_id, version, audience, title, body_md)
   select id, '2027-02', 'applicant', 'Privacy notice for applicants', $notice$
   ## Who we are
   …the full new text, in the same Markdown style as the current notice…
   $notice$
   from hub.chapters where slug = 'sprout2stem';
   ```
3. In Organization → Privacy and launch, mark the new version adviser-approved with a reference. New applicants see and accept the newest approved version. Existing applicants keep a record of the version they accepted.

## Interview day problems

| Problem | What to do |
|---|---|
| Only one interviewer has arrived | Wait up to 10 minutes. Ask the coordinator to find a substitute (Scheduling shows who's free). Overriding is a last resort: it requires a written reason and the President is notified |
| Recording button is greyed out | The applicant hasn't agreed. They can tick it on their waiting-room page; if they don't want to, interview without recording |
| Where recordings go | The file downloads to the interviewer's computer when they click **Stop recording and save**. Keep it private (not on shared drives or chats), and delete it within 30 days after decisions are released |
| Applicant can't join the video call | The **Join the video call** button appears only after admission. Check the interviewer page shows them "Waiting", then admit |
| Video says it isn't connecting | The network blocks direct connections. Use the **Google Meet (backup)** link on the interview page, or ask the applicant to try a phone hotspot |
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
