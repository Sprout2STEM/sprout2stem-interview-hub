# Database

PostgreSQL 17 locally (embedded), any PostgreSQL 15 or newer in production, as long as the provider allows custom roles, `SECURITY DEFINER` functions and row-level security. Schema changes are plain SQL files in `db/migrations`, applied in order by `npm run db:migrate`. Each file runs in its own transaction and is recorded in `hub_meta.schema_migrations`.

## Migrations

| File | Contents |
|---|---|
| `0001_roles_and_schemas.sql` | Roles, schemas `hub` and `hub_auth`, default privileges (no `EXECUTE` for `PUBLIC`) |
| `0002_tables.sql` | All tables, constraints, composite chapter foreign keys, indexes |
| `0003_functions.sql` | Helper functions and workflow functions (`SECURITY DEFINER`, pinned `search_path`) |
| `0004_security.sql` | More definer functions, triggers, row-level security policies, grants |
| `0005_accommodation_details.sql` | Accommodation details moved to their own table with stricter access |
| `0006_backup_support.sql` | Read access for the backup role, `hub.scrub_restored_subject` |
| `0007_cascade_safe_triggers.sql` | Immutability triggers allow cascaded deletes from an authorized deletion |
| `0008_tombstone_export_and_mfa_reset.sql` | `hub.list_tombstones()` and `hub.reset_staff_mfa()`, both President or Super Admin only, both logged |
| `0024_waiting_room_privacy.sql` | `hub.call_me` and `hub.call_news` give the list of people only to someone who has been let in; `hub.meeting_ask_to_join` takes 40 waiting at once and 200 in ten minutes per meeting |
| `0014` to `0023` | Each file starts with a comment saying what it does and why |
| `0013_access_codes_and_applicant_ids.sql` | Applicant IDs (`applications.applicant_number`, shown as S2S-0001) and application passwords: `hub.application_invites` (only a SHA-256 hash of each password; RLS forced; readable by the President, coordinator and Super Admin), `hub.create_invite` / `hub.revoke_invite` (President or coordinator), `hub.invite_status` and `hub.redeem_invite` (applicants), `hub.set_invites_required`. While the setting `applications_require_invite` is on, the insert rule on `hub.applications` refuses applications that weren't started with a password, and a trigger keeps a password's department from being changed |
| `0012_meetings_and_recording.sql` | `hub.start_meeting` (an online interview now, without a slot; President or coordinator), `hub.consent_to_recording` / `hub.recording_consented` (consent kind `interview_recording`), and host-only recording on/off call messages, refused without consent **Unused:** the site has no recording feature, so nothing calls the consent functions |
| `0011_video_calls.sql` | `hub.call_signals` (no direct access; RLS forced) and `hub.call_member` / `hub.call_send` / `hub.call_fetch` for the in-Hub video call; messages deleted after a day |
| `0010_passwords_and_interview_requests.sql` | Password hashes and login challenges for sign-in, sign-up and reset; interview requests with `hub.request_interview` / `hub.decide_interview_request`; `hub.set_notification_emails`; the hear-back note; up to 10 department choices |
| `0009_retention_enforcement.sql` | `hub.enforce_retention()` (job runner only), the activation guard on retention rules, and the report counting drafts from the deadline |

**Never edit a migration that has run anywhere real.** Add a new numbered file instead. The restore tool refuses a backup taken at a different migration level.

## Roles

| Role | Login | Bypasses RLS | Purpose |
|---|---|---|---|
| `hub_owner` | No | No (RLS forced) | Owns schemas and tables |
| `hub_definer` | No | Yes | Owns the reviewed `SECURITY DEFINER` functions |
| `hub_auth_rt` | Yes | No | Sign-in codes, sessions, authenticator factors, rate limits |
| `hub_applicant_rt` | Yes | No | Applicant requests |
| `hub_staff_rt` | Yes | No | Staff requests |
| `hub_jobs_rt` | Yes | No | Job runner |
| `hub_backup_ro` | Yes | Yes (read-only grants) | Encrypted backup script only |

Runtime roles are `NOINHERIT NOCREATEDB NOCREATEROLE`. Passwords are set outside migrations: `scripts/lib/migrate-lib.ts#setRolePasswords` locally, and by the owner in production (see `docs/DEPLOYMENT.md`).

## Identity inside the database

The app sets three transaction-local settings before any query (`src/lib/db/context.ts`):

- `app.user_id`: the signed-in user's id
- `app.chapter_id`: the chapter
- `app.actor_kind`: `applicant`, `staff` or `system`

Helper functions read them: `hub.uid()`, `hub.chapter()`, `hub.actor_kind()`, `hub.has_role(role)`, `hub.has_any_role(...)`, `hub.is_assigned(interview)`, `hub.is_conflicted(application)`, `hub.can_see_application(application)`, `hub.can_see_evaluations(application)`, `hub.can_see_panel_material(interview)`, `hub.has_submitted_scorecard(interview)`. If a setting is missing they return NULL or false, and policies deny.

## Tables by area

**Sign-in (`hub_auth`):** `users`, `sessions`, `email_codes`, `totp_factors`, `rate_limits`.

**Organization:** `organizations`, `chapters`, `platform_settings` (data mode, support contact, adviser approval), `departments`, `staff_members`, `role_assignments` (role plus optional department), `access_grants` (time-limited evaluation access granted by the President).

**Cycles and forms:** `cycles` (dates, panel size, status, approval), `tracks` (a department inside a cycle, with kit, rubric and capacity), `form_versions` (frozen once published), `form_questions`.

**Applicants:** `applicant_profiles`, `guardian_contacts` (encrypted), `guardian_acknowledgments`, `applicant_accommodations` (encrypted details), `applications`, `application_choices` (ranked), `application_answers`, `application_revisions`, `stage_transitions`, `application_reviews`, `conflict_declarations`.

**Interview materials:** `competencies`, `questions`, `kits`, `kit_items`, `rubrics`, `rubric_criteria`, `rubric_levels`.

**Scheduling and rooms:** `locations`, `availability`, `interview_slots`, `interviews` (meeting link encrypted), `interview_assignments` (lead and panelists), `room_presence`, `admission_overrides`, `attendance_events`, `device_checks`.

**Evaluation:** `scorecards`, `criterion_scores` (score and evidence), `scorecard_amendments`, `interview_notes` (private or panel).

**Decisions:** `deliberation_entries`, `decision_proposals`, `release_batches`, `decisions`, `decision_rationales`, `decision_changes`, `offers`.

**Messages and jobs:** `notifications`, `outbound_emails` (queue with idempotency keys), `jobs`, `video_usage_ledger`.

**Privacy and operations:** `privacy_notices`, `consent_records`, `retention_policies`, `retention_reports`, `deletion_requests`, `deletion_tombstones`, `audit_events` (append-only), `backup_runs`.

## Rules the database enforces

- **Who sees an application:** the applicant; the President; the coordinator (no evaluation content without a grant); department leads for applications that chose their department; interviewers only for applications they're assigned to interview. Anyone with a declared conflict sees nothing.
- **Independent scoring:** you can see panel scorecards and panel notes only after you've submitted your own scorecard for that interview. Private notes are author-only.
- **Locked records:** a submitted scorecard and its scores can't be updated (`trg_scorecard_lock`); changes are `scorecard_amendments`. Decisions, rationales, changes and audit events can only be written by definer functions (`trg_definer_only`). Both triggers allow deletes only when cascading from an authorized parent deletion (`pg_trigger_depth() > 1`).
- **Two interviewers:** `hub.admit_applicant` counts assigned interviewers whose heartbeat is newer than 45 seconds (`hub.present_interviewers`) against the cycle's panel size. Below that, admission needs `hub.override_admission` with a written reason; it's logged and the President is notified.
- **Release:** decisions become visible to applicants only after `released_at` is set by a release batch. Applicants see the outcome and department, never scores or rationale.
- **Retention:** a rule can be switched to `active` only after the adult adviser's approval is recorded (`trg_retention_activation`), only by a Super Admin, and only with a reference to the adviser's review. `hub.enforce_retention()` runs only as the job runner, re-checks the approval, and deletes only for active rules: unsubmitted drafts N days after the cycle's deadline, private notes and declined applications N days after decisions are released, old attendance/device-check/sent-email logs (never messages still waiting), and old activity-log entries. Each run is logged with counts.
- **Launch gate:** `trg_cycle_open_guard` refuses to open a cycle without `approved_at` and `hub.launch_ready()`, which is true in synthetic mode or when adviser approval is recorded.
- **Conflicts:** `trg_prevent_conflicted_assignment` refuses to assign someone with a declared conflict.
- **Forms:** published form versions and their questions can't change (`trg_guard_form_versions`, `trg_guard_form_questions`). Published kits and rubrics are guarded the same way (`trg_guard_material_children`).

## Local database

- `npm run dev` starts PostgreSQL on `127.0.0.1:54329` (data in `.local/pgdata`), applies migrations, seeds synthetic data on first run, and starts Next.js and the job loop.
- `npm run db:reset` wipes `.local/pgdata` and starts again. `npm run db:seed` adds the synthetic data set (`.local/demo-accounts.txt` lists the demo accounts and their authenticator secrets).
- `npm test` starts a separate temporary PostgreSQL on a random port. `npm run test:e2e` uses `.local/e2e-pg` on port 54339. Neither touches your development data.

## Connection pooling

Every runtime query runs inside a transaction that sets its identity first, so transaction-mode poolers (for example Supabase's port 6543) are safe. Set `DATABASE_POOLER_MODE=true` to turn off prepared statements, which transaction poolers don't support.

## Capacity

A full cycle (a few hundred applicants, a few thousand answers, scores and emails) is a few megabytes. The Supabase Free 500 MB limit is not a concern. Organization → System and usage shows the current size (`hub.usage_snapshot`).
