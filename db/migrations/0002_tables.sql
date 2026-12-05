-- 0002 — Tables
-- Every chapter-scoped table carries chapter_id and a UNIQUE (chapter_id, id) key so that
-- references can be declared as composite foreign keys: a row can never point at a row
-- that belongs to a different chapter.

set role hub_owner;

-- ───────────────────────────── Sign-in (hub_auth) ─────────────────────────────

create table hub_auth.users (
  id              uuid primary key default gen_random_uuid(),
  email           text not null unique check (email = lower(email) and position('@' in email) > 1),
  created_at      timestamptz not null default now(),
  last_sign_in_at timestamptz,
  disabled_at     timestamptz
);

create table hub_auth.sessions (
  id                   uuid primary key default gen_random_uuid(),
  user_id              uuid not null references hub_auth.users(id) on delete cascade,
  token_hash           text not null unique,
  created_at           timestamptz not null default now(),
  last_seen_at         timestamptz not null default now(),
  expires_at           timestamptz not null,
  idle_timeout_seconds integer not null check (idle_timeout_seconds > 0),
  persistent           boolean not null default false,
  mfa_verified_at      timestamptz,
  step_up_at           timestamptz,
  user_agent           text,
  revoked_at           timestamptz
);
create index on hub_auth.sessions (user_id);

create table hub_auth.email_codes (
  id          uuid primary key default gen_random_uuid(),
  email       text not null check (email = lower(email)),
  purpose     text not null check (purpose in ('sign_in', 'step_up')),
  code_hash   text not null,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null,
  attempts    integer not null default 0,
  consumed_at timestamptz
);
create index on hub_auth.email_codes (email, purpose, created_at desc);

create table hub_auth.totp_factors (
  user_id        uuid primary key references hub_auth.users(id) on delete cascade,
  secret_enc     text not null,
  confirmed_at   timestamptz,
  last_used_step bigint,
  recovery_codes jsonb not null default '[]'::jsonb,
  created_at     timestamptz not null default now()
);

create table hub_auth.rate_limits (
  bucket       text not null,
  window_start timestamptz not null,
  count        integer not null default 0,
  primary key (bucket, window_start)
);

-- ───────────────────────────── Organization ─────────────────────────────

create table hub.organizations (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  slug       text not null unique,
  created_at timestamptz not null default now()
);

create table hub.chapters (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references hub.organizations(id),
  name            text not null,
  slug            text not null unique,
  timezone        text not null default 'America/New_York',
  created_at      timestamptz not null default now()
);

create table hub.platform_settings (
  chapter_id uuid not null references hub.chapters(id),
  key        text not null,
  value      jsonb not null,
  updated_by uuid,
  updated_at timestamptz not null default now(),
  primary key (chapter_id, key)
);

create table hub.departments (
  id          uuid primary key default gen_random_uuid(),
  chapter_id  uuid not null references hub.chapters(id),
  name        text not null,
  slug        text not null,
  description text not null default '',
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  unique (chapter_id, slug),
  unique (chapter_id, id)
);

create table hub.staff_members (
  id                     uuid primary key default gen_random_uuid(),
  chapter_id             uuid not null references hub.chapters(id),
  user_id                uuid not null references hub_auth.users(id) on delete cascade,
  display_name           text not null,
  email                  text not null check (email = lower(email)),
  status                 text not null default 'active' check (status in ('invited', 'active', 'deactivated')),
  confidentiality_ack_at timestamptz,
  created_at             timestamptz not null default now(),
  unique (chapter_id, user_id),
  unique (chapter_id, id)
);

create table hub.role_assignments (
  id              uuid primary key default gen_random_uuid(),
  chapter_id      uuid not null,
  staff_member_id uuid not null,
  role            text not null check (role in ('super_admin', 'president', 'coordinator', 'department_lead', 'interviewer')),
  department_id   uuid,
  granted_by      uuid,
  granted_at      timestamptz not null default now(),
  expires_at      timestamptz,
  revoked_at      timestamptz,
  foreign key (chapter_id, staff_member_id) references hub.staff_members(chapter_id, id) on delete cascade,
  foreign key (chapter_id, department_id) references hub.departments(chapter_id, id),
  check (role <> 'department_lead' or department_id is not null),
  check (role not in ('super_admin', 'president', 'coordinator') or department_id is null)
);
create index on hub.role_assignments (staff_member_id) where revoked_at is null;

-- ───────────────────────────── Recruitment cycles ─────────────────────────────

create table hub.cycles (
  id                      uuid primary key default gen_random_uuid(),
  chapter_id              uuid not null references hub.chapters(id),
  name                    text not null,
  slug                    text not null,
  description             text not null default '',
  status                  text not null default 'draft'
                          check (status in ('draft', 'open', 'reviewing', 'interviewing', 'deliberating', 'decided', 'archived')),
  opens_at                timestamptz,
  closes_at               timestamptz,
  interviews_start        timestamptz,
  interviews_end          timestamptz,
  decision_release_at     timestamptz,
  max_department_choices  integer not null default 2 check (max_department_choices between 1 and 3),
  choices_ranked          boolean not null default true,
  interview_structure     text not null default 'combined' check (interview_structure in ('combined', 'per_department')),
  screening_enabled       boolean not null default false,
  min_interviewers        integer not null default 2 check (min_interviewers between 1 and 4),
  interview_minutes       integer not null default 40 check (interview_minutes between 15 and 45),
  reschedule_limit        integer not null default 2 check (reschedule_limit between 0 and 5),
  reschedule_cutoff_hours integer not null default 24 check (reschedule_cutoff_hours between 0 and 168),
  scorecard_due_hours     integer not null default 24,
  offer_response_days     integer not null default 7,
  approved_by             uuid,
  approved_at             timestamptz,
  created_at              timestamptz not null default now(),
  unique (chapter_id, slug),
  unique (chapter_id, id)
);

create table hub.access_grants (
  id              uuid primary key default gen_random_uuid(),
  chapter_id      uuid not null,
  staff_member_id uuid not null,
  scope           text not null check (scope in ('evaluations', 'break_glass')),
  cycle_id        uuid,
  reason          text not null check (length(trim(reason)) >= 10),
  granted_by      uuid not null,
  created_at      timestamptz not null default now(),
  expires_at      timestamptz not null,
  revoked_at      timestamptz,
  foreign key (chapter_id, staff_member_id) references hub.staff_members(chapter_id, id) on delete cascade,
  foreign key (chapter_id, cycle_id) references hub.cycles(chapter_id, id)
);

create table hub.tracks (
  id            uuid primary key default gen_random_uuid(),
  chapter_id    uuid not null,
  cycle_id      uuid not null,
  department_id uuid not null,
  name          text not null,
  description   text not null default '',
  capacity      integer check (capacity is null or capacity >= 0),
  kit_id        uuid,
  rubric_id     uuid,
  status        text not null default 'active' check (status in ('active', 'closed')),
  created_at    timestamptz not null default now(),
  foreign key (chapter_id, cycle_id) references hub.cycles(chapter_id, id) on delete cascade,
  foreign key (chapter_id, department_id) references hub.departments(chapter_id, id),
  unique (cycle_id, department_id),
  unique (chapter_id, id)
);

create table hub.form_versions (
  id           uuid primary key default gen_random_uuid(),
  chapter_id   uuid not null,
  cycle_id     uuid not null,
  version      integer not null,
  status       text not null default 'draft' check (status in ('draft', 'published', 'retired')),
  published_at timestamptz,
  published_by uuid,
  created_at   timestamptz not null default now(),
  foreign key (chapter_id, cycle_id) references hub.cycles(chapter_id, id) on delete cascade,
  unique (cycle_id, version),
  unique (chapter_id, id)
);
create unique index form_versions_one_published on hub.form_versions (cycle_id) where status = 'published';

create table hub.form_questions (
  id              uuid primary key default gen_random_uuid(),
  chapter_id      uuid not null,
  form_version_id uuid not null,
  track_id        uuid,
  position        integer not null,
  kind            text not null check (kind in ('short_text', 'long_text', 'single_choice', 'multi_choice', 'yes_no', 'url')),
  label           text not null check (length(label) between 1 and 500),
  help_text       text not null default '',
  required        boolean not null default true,
  options         jsonb not null default '[]'::jsonb,
  max_length      integer check (max_length is null or max_length between 1 and 10000),
  created_at      timestamptz not null default now(),
  foreign key (chapter_id, form_version_id) references hub.form_versions(chapter_id, id) on delete cascade,
  foreign key (chapter_id, track_id) references hub.tracks(chapter_id, id),
  unique (chapter_id, id)
);

-- ───────────────────────────── Applicants ─────────────────────────────

create table hub.applicant_profiles (
  user_id                 uuid primary key references hub_auth.users(id) on delete cascade,
  first_name              text not null check (length(first_name) between 1 and 100),
  last_name               text not null check (length(last_name) between 1 and 100),
  preferred_name          text check (preferred_name is null or length(preferred_name) <= 100),
  pronouns                text check (pronouns is null or length(pronouns) <= 40),
  school                  text check (school is null or length(school) <= 200),
  grade_level             text check (grade_level is null or length(grade_level) <= 40),
  age_group               text not null check (age_group in ('13_17', '18_plus')),
  contact_email           text not null check (contact_email = lower(contact_email)),
  accommodation_requested boolean not null default false,
  accommodation_summary   text check (accommodation_summary is null or length(accommodation_summary) <= 200),
  accommodation_detail_enc text,
  privacy_notice_version  text,
  privacy_accepted_at     timestamptz,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now()
);

create table hub.guardian_contacts (
  applicant_user_id uuid primary key references hub.applicant_profiles(user_id) on delete cascade,
  name_enc          text not null,
  email_enc         text not null,
  email_hash        text not null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create table hub.guardian_acknowledgments (
  id                uuid primary key default gen_random_uuid(),
  applicant_user_id uuid not null references hub.applicant_profiles(user_id) on delete cascade,
  token_hash        text not null unique,
  notice_version    text not null,
  sent_count        integer not null default 1,
  created_at        timestamptz not null default now(),
  expires_at        timestamptz not null,
  acknowledged_at   timestamptz,
  acknowledged_name text
);

create table hub.applications (
  id               uuid primary key default gen_random_uuid(),
  chapter_id       uuid not null,
  cycle_id         uuid not null,
  applicant_user_id uuid not null references hub.applicant_profiles(user_id) on delete cascade,
  form_version_id  uuid not null,
  status           text not null default 'draft' check (status in ('draft', 'submitted', 'withdrawn')),
  stage            text not null default 'new'
                   check (stage in ('new', 'screening', 'screened_out', 'interview', 'deliberation', 'decided')),
  submitted_at     timestamptz,
  withdrawn_at     timestamptz,
  withdraw_reason  text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  foreign key (chapter_id, cycle_id) references hub.cycles(chapter_id, id),
  foreign key (chapter_id, form_version_id) references hub.form_versions(chapter_id, id),
  unique (cycle_id, applicant_user_id),
  unique (chapter_id, id)
);

create table hub.application_choices (
  id             uuid primary key default gen_random_uuid(),
  chapter_id     uuid not null,
  application_id uuid not null,
  track_id       uuid not null,
  rank           integer check (rank is null or rank between 1 and 3),
  foreign key (chapter_id, application_id) references hub.applications(chapter_id, id) on delete cascade,
  foreign key (chapter_id, track_id) references hub.tracks(chapter_id, id),
  unique (application_id, track_id)
);
create unique index application_choices_rank on hub.application_choices (application_id, rank) where rank is not null;

create table hub.application_answers (
  id             uuid primary key default gen_random_uuid(),
  chapter_id     uuid not null,
  application_id uuid not null,
  question_id    uuid not null,
  value          jsonb not null,
  updated_at     timestamptz not null default now(),
  foreign key (chapter_id, application_id) references hub.applications(chapter_id, id) on delete cascade,
  foreign key (chapter_id, question_id) references hub.form_questions(chapter_id, id),
  unique (application_id, question_id)
);

create table hub.application_revisions (
  id             uuid primary key default gen_random_uuid(),
  chapter_id     uuid not null,
  application_id uuid not null,
  snapshot       jsonb not null,
  created_at     timestamptz not null default now(),
  foreign key (chapter_id, application_id) references hub.applications(chapter_id, id) on delete cascade
);

create table hub.stage_transitions (
  id             uuid primary key default gen_random_uuid(),
  chapter_id     uuid not null,
  application_id uuid not null,
  from_stage     text not null,
  to_stage       text not null,
  actor_user_id  uuid,
  reason         text,
  created_at     timestamptz not null default now(),
  foreign key (chapter_id, application_id) references hub.applications(chapter_id, id) on delete cascade
);

create table hub.application_reviews (
  id                 uuid primary key default gen_random_uuid(),
  chapter_id         uuid not null,
  application_id     uuid not null,
  track_id           uuid not null,
  reviewer_staff_id  uuid not null,
  recommendation     text not null check (recommendation in ('advance', 'hold', 'decline')),
  note               text not null check (length(trim(note)) >= 10),
  created_at         timestamptz not null default now(),
  foreign key (chapter_id, application_id) references hub.applications(chapter_id, id) on delete cascade,
  foreign key (chapter_id, track_id) references hub.tracks(chapter_id, id),
  foreign key (chapter_id, reviewer_staff_id) references hub.staff_members(chapter_id, id),
  unique (application_id, track_id, reviewer_staff_id)
);

create table hub.conflict_declarations (
  id              uuid primary key default gen_random_uuid(),
  chapter_id      uuid not null,
  staff_member_id uuid not null,
  application_id  uuid not null,
  category        text not null check (category in ('family', 'close_friend', 'other')),
  note            text,
  created_at      timestamptz not null default now(),
  foreign key (chapter_id, staff_member_id) references hub.staff_members(chapter_id, id) on delete cascade,
  foreign key (chapter_id, application_id) references hub.applications(chapter_id, id) on delete cascade,
  unique (staff_member_id, application_id)
);

-- ───────────────────────────── Interview materials ─────────────────────────────

create table hub.competencies (
  id          uuid primary key default gen_random_uuid(),
  chapter_id  uuid not null references hub.chapters(id),
  name        text not null,
  description text not null default '',
  unique (chapter_id, id)
);

create table hub.questions (
  id            uuid primary key default gen_random_uuid(),
  chapter_id    uuid not null,
  department_id uuid,
  competency_id uuid,
  prompt        text not null check (length(prompt) between 5 and 1000),
  guidance      text not null default '',
  active        boolean not null default true,
  created_at    timestamptz not null default now(),
  foreign key (chapter_id, department_id) references hub.departments(chapter_id, id),
  foreign key (chapter_id, competency_id) references hub.competencies(chapter_id, id),
  unique (chapter_id, id)
);

create table hub.kits (
  id               uuid primary key default gen_random_uuid(),
  chapter_id       uuid not null,
  department_id    uuid,
  name             text not null,
  duration_minutes integer not null default 40,
  version          integer not null default 1,
  status           text not null default 'draft' check (status in ('draft', 'published', 'retired')),
  created_at       timestamptz not null default now(),
  foreign key (chapter_id, department_id) references hub.departments(chapter_id, id),
  unique (chapter_id, id)
);

create table hub.kit_items (
  id          uuid primary key default gen_random_uuid(),
  chapter_id  uuid not null,
  kit_id      uuid not null,
  question_id uuid not null,
  position    integer not null,
  minutes     integer not null default 5,
  foreign key (chapter_id, kit_id) references hub.kits(chapter_id, id) on delete cascade,
  foreign key (chapter_id, question_id) references hub.questions(chapter_id, id),
  unique (kit_id, position)
);

create table hub.rubrics (
  id            uuid primary key default gen_random_uuid(),
  chapter_id    uuid not null,
  department_id uuid,
  name          text not null,
  version       integer not null default 1,
  status        text not null default 'draft' check (status in ('draft', 'published', 'retired')),
  created_at    timestamptz not null default now(),
  foreign key (chapter_id, department_id) references hub.departments(chapter_id, id),
  unique (chapter_id, id)
);

create table hub.rubric_criteria (
  id            uuid primary key default gen_random_uuid(),
  chapter_id    uuid not null,
  rubric_id     uuid not null,
  competency_id uuid,
  name          text not null,
  description   text not null default '',
  position      integer not null,
  foreign key (chapter_id, rubric_id) references hub.rubrics(chapter_id, id) on delete cascade,
  foreign key (chapter_id, competency_id) references hub.competencies(chapter_id, id),
  unique (chapter_id, id)
);

create table hub.rubric_levels (
  id           uuid primary key default gen_random_uuid(),
  chapter_id   uuid not null,
  criterion_id uuid not null,
  level        integer not null check (level between 1 and 4),
  descriptor   text not null,
  foreign key (chapter_id, criterion_id) references hub.rubric_criteria(chapter_id, id) on delete cascade,
  unique (criterion_id, level)
);

alter table hub.tracks add foreign key (chapter_id, kit_id) references hub.kits(chapter_id, id);
alter table hub.tracks add foreign key (chapter_id, rubric_id) references hub.rubrics(chapter_id, id);

-- ───────────────────────────── Scheduling ─────────────────────────────

create table hub.locations (
  id         uuid primary key default gen_random_uuid(),
  chapter_id uuid not null references hub.chapters(id),
  name       text not null,
  details    text not null default '',
  active     boolean not null default true,
  unique (chapter_id, id)
);

create table hub.availability (
  id              uuid primary key default gen_random_uuid(),
  chapter_id      uuid not null,
  cycle_id        uuid not null,
  staff_member_id uuid not null,
  starts_at       timestamptz not null,
  ends_at         timestamptz not null,
  mode            text not null default 'either' check (mode in ('online', 'in_person', 'either')),
  created_at      timestamptz not null default now(),
  foreign key (chapter_id, cycle_id) references hub.cycles(chapter_id, id) on delete cascade,
  foreign key (chapter_id, staff_member_id) references hub.staff_members(chapter_id, id) on delete cascade,
  check (ends_at > starts_at)
);

create table hub.interview_slots (
  id              uuid primary key default gen_random_uuid(),
  chapter_id      uuid not null,
  cycle_id        uuid not null,
  track_id        uuid not null,
  starts_at       timestamptz not null,
  ends_at         timestamptz not null,
  mode            text not null check (mode in ('online', 'in_person')),
  location_id     uuid,
  status          text not null default 'open' check (status in ('open', 'held', 'booked', 'cancelled')),
  hold_user_id    uuid,
  hold_expires_at timestamptz,
  created_by      uuid,
  created_at      timestamptz not null default now(),
  foreign key (chapter_id, cycle_id) references hub.cycles(chapter_id, id) on delete cascade,
  foreign key (chapter_id, track_id) references hub.tracks(chapter_id, id) on delete cascade,
  foreign key (chapter_id, location_id) references hub.locations(chapter_id, id),
  check (ends_at > starts_at),
  check (mode = 'online' or location_id is not null),
  unique (chapter_id, id)
);

create table hub.interviews (
  id                uuid primary key default gen_random_uuid(),
  chapter_id        uuid not null,
  cycle_id          uuid not null,
  application_id    uuid not null,
  track_id          uuid not null,
  slot_id           uuid,
  starts_at         timestamptz not null,
  ends_at           timestamptz not null,
  mode              text not null check (mode in ('online', 'in_person')),
  location_id       uuid,
  kit_id            uuid,
  rubric_id         uuid,
  meeting_url_enc   text,
  status            text not null default 'scheduled'
                    check (status in ('scheduled', 'in_progress', 'completed', 'no_show', 'cancelled')),
  reschedule_count  integer not null default 0,
  cancelled_reason  text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  foreign key (chapter_id, cycle_id) references hub.cycles(chapter_id, id),
  foreign key (chapter_id, application_id) references hub.applications(chapter_id, id) on delete cascade,
  foreign key (chapter_id, track_id) references hub.tracks(chapter_id, id),
  foreign key (chapter_id, slot_id) references hub.interview_slots(chapter_id, id),
  foreign key (chapter_id, location_id) references hub.locations(chapter_id, id),
  foreign key (chapter_id, kit_id) references hub.kits(chapter_id, id),
  foreign key (chapter_id, rubric_id) references hub.rubrics(chapter_id, id),
  check (ends_at > starts_at),
  unique (chapter_id, id)
);
create unique index interviews_one_active_per_application on hub.interviews (application_id)
  where status in ('scheduled', 'in_progress');

create table hub.interview_assignments (
  id              uuid primary key default gen_random_uuid(),
  chapter_id      uuid not null,
  interview_id    uuid not null,
  staff_member_id uuid not null,
  role            text not null default 'panelist' check (role in ('lead', 'panelist')),
  assigned_by     uuid,
  created_at      timestamptz not null default now(),
  foreign key (chapter_id, interview_id) references hub.interviews(chapter_id, id) on delete cascade,
  foreign key (chapter_id, staff_member_id) references hub.staff_members(chapter_id, id),
  unique (interview_id, staff_member_id)
);
create unique index interview_assignments_one_lead on hub.interview_assignments (interview_id) where role = 'lead';

create table hub.room_presence (
  id           uuid primary key default gen_random_uuid(),
  chapter_id   uuid not null,
  interview_id uuid not null,
  user_id      uuid not null,
  role         text not null check (role in ('interviewer', 'applicant')),
  status       text not null check (status in ('present', 'waiting', 'admitted', 'denied', 'left')),
  last_seen_at timestamptz not null default now(),
  admitted_by  uuid,
  admitted_at  timestamptz,
  created_at   timestamptz not null default now(),
  foreign key (chapter_id, interview_id) references hub.interviews(chapter_id, id) on delete cascade,
  unique (interview_id, user_id)
);

create table hub.admission_overrides (
  id                  uuid primary key default gen_random_uuid(),
  chapter_id          uuid not null,
  interview_id        uuid not null,
  actor_user_id       uuid not null,
  reason              text not null check (length(trim(reason)) >= 15),
  present_interviewers integer not null,
  created_at          timestamptz not null default now(),
  foreign key (chapter_id, interview_id) references hub.interviews(chapter_id, id) on delete cascade
);

create table hub.attendance_events (
  id           uuid primary key default gen_random_uuid(),
  chapter_id   uuid not null,
  interview_id uuid not null,
  user_id      uuid,
  subject      text not null check (subject in ('applicant', 'interviewer')),
  event        text not null check (event in ('checked_in', 'joined', 'left', 'admitted', 'no_show')),
  source       text not null default 'hub' check (source in ('hub', 'manual')),
  recorded_by  uuid,
  created_at   timestamptz not null default now(),
  foreign key (chapter_id, interview_id) references hub.interviews(chapter_id, id) on delete cascade
);

create table hub.device_checks (
  id           uuid primary key default gen_random_uuid(),
  chapter_id   uuid not null references hub.chapters(id),
  user_id      uuid not null references hub_auth.users(id) on delete cascade,
  browser      text,
  platform     text,
  camera_ok    boolean not null,
  mic_ok       boolean not null,
  speaker_ok   boolean not null,
  network_ok   boolean not null,
  created_at   timestamptz not null default now()
);

-- ───────────────────────────── Evaluation ─────────────────────────────

create table hub.scorecards (
  id              uuid primary key default gen_random_uuid(),
  chapter_id      uuid not null,
  interview_id    uuid not null,
  staff_member_id uuid not null,
  rubric_id       uuid not null,
  status          text not null default 'draft' check (status in ('draft', 'submitted')),
  recommendation  text check (recommendation in ('strong_yes', 'yes', 'no', 'strong_no')),
  summary         text not null default '',
  submitted_at    timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  foreign key (chapter_id, interview_id) references hub.interviews(chapter_id, id) on delete cascade,
  foreign key (chapter_id, staff_member_id) references hub.staff_members(chapter_id, id),
  foreign key (chapter_id, rubric_id) references hub.rubrics(chapter_id, id),
  unique (interview_id, staff_member_id),
  unique (chapter_id, id)
);

create table hub.criterion_scores (
  id           uuid primary key default gen_random_uuid(),
  chapter_id   uuid not null,
  scorecard_id uuid not null,
  criterion_id uuid not null,
  score        integer check (score between 1 and 4),
  evidence     text not null default '',
  foreign key (chapter_id, scorecard_id) references hub.scorecards(chapter_id, id) on delete cascade,
  foreign key (chapter_id, criterion_id) references hub.rubric_criteria(chapter_id, id),
  unique (scorecard_id, criterion_id)
);

create table hub.scorecard_amendments (
  id            uuid primary key default gen_random_uuid(),
  chapter_id    uuid not null,
  scorecard_id  uuid not null,
  actor_user_id uuid not null,
  reason        text not null check (length(trim(reason)) >= 10),
  before        jsonb not null,
  after         jsonb not null,
  created_at    timestamptz not null default now(),
  foreign key (chapter_id, scorecard_id) references hub.scorecards(chapter_id, id) on delete cascade
);

create table hub.interview_notes (
  id              uuid primary key default gen_random_uuid(),
  chapter_id      uuid not null,
  interview_id    uuid not null,
  author_staff_id uuid not null,
  visibility      text not null check (visibility in ('private', 'panel')),
  body            text not null default '',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  foreign key (chapter_id, interview_id) references hub.interviews(chapter_id, id) on delete cascade,
  foreign key (chapter_id, author_staff_id) references hub.staff_members(chapter_id, id),
  unique (interview_id, author_staff_id, visibility)
);

-- ───────────────────────────── Deliberation and decisions ─────────────────────────────

create table hub.deliberation_entries (
  id              uuid primary key default gen_random_uuid(),
  chapter_id      uuid not null,
  application_id  uuid not null,
  summary         text not null check (length(trim(summary)) >= 10),
  participants    text not null default '',
  author_staff_id uuid not null,
  created_at      timestamptz not null default now(),
  foreign key (chapter_id, application_id) references hub.applications(chapter_id, id) on delete cascade,
  foreign key (chapter_id, author_staff_id) references hub.staff_members(chapter_id, id)
);

create table hub.decision_proposals (
  id                  uuid primary key default gen_random_uuid(),
  chapter_id          uuid not null,
  application_id      uuid not null,
  track_id            uuid,
  outcome             text not null check (outcome in ('accept', 'waitlist', 'decline')),
  rationale           text not null check (length(trim(rationale)) >= 20),
  proposed_by_staff_id uuid not null,
  created_at          timestamptz not null default now(),
  foreign key (chapter_id, application_id) references hub.applications(chapter_id, id) on delete cascade,
  foreign key (chapter_id, track_id) references hub.tracks(chapter_id, id),
  foreign key (chapter_id, proposed_by_staff_id) references hub.staff_members(chapter_id, id)
);

create table hub.release_batches (
  id            uuid primary key default gen_random_uuid(),
  chapter_id    uuid not null,
  cycle_id      uuid not null,
  scheduled_for timestamptz not null,
  status        text not null default 'scheduled' check (status in ('scheduled', 'released', 'cancelled')),
  approved_by   uuid not null,
  released_at   timestamptz,
  created_at    timestamptz not null default now(),
  foreign key (chapter_id, cycle_id) references hub.cycles(chapter_id, id),
  unique (chapter_id, id)
);

create table hub.decisions (
  id                    uuid primary key default gen_random_uuid(),
  chapter_id            uuid not null,
  cycle_id              uuid not null,
  application_id        uuid not null unique,
  track_id              uuid,
  outcome               text not null check (outcome in ('accept', 'waitlist', 'decline')),
  waitlist_rank         integer,
  finalized_by_staff_id uuid not null,
  finalized_at          timestamptz not null default now(),
  release_batch_id      uuid,
  released_at           timestamptz,
  version               integer not null default 1,
  updated_at            timestamptz not null default now(),
  foreign key (chapter_id, cycle_id) references hub.cycles(chapter_id, id),
  foreign key (chapter_id, application_id) references hub.applications(chapter_id, id) on delete cascade,
  foreign key (chapter_id, track_id) references hub.tracks(chapter_id, id),
  foreign key (chapter_id, finalized_by_staff_id) references hub.staff_members(chapter_id, id),
  foreign key (chapter_id, release_batch_id) references hub.release_batches(chapter_id, id),
  check (outcome <> 'accept' or track_id is not null),
  unique (chapter_id, id)
);

create table hub.decision_rationales (
  decision_id uuid primary key references hub.decisions(id) on delete cascade,
  chapter_id  uuid not null references hub.chapters(id),
  rationale   text not null check (length(trim(rationale)) >= 20),
  updated_at  timestamptz not null default now()
);

create table hub.decision_changes (
  id            uuid primary key default gen_random_uuid(),
  chapter_id    uuid not null,
  decision_id   uuid not null,
  before        jsonb not null,
  after         jsonb not null,
  reason        text not null check (length(trim(reason)) >= 15),
  actor_user_id uuid not null,
  created_at    timestamptz not null default now(),
  foreign key (chapter_id, decision_id) references hub.decisions(chapter_id, id) on delete cascade
);

create table hub.offers (
  id           uuid primary key default gen_random_uuid(),
  chapter_id   uuid not null,
  decision_id  uuid not null unique,
  respond_by   timestamptz not null,
  response     text not null default 'pending' check (response in ('pending', 'accepted', 'declined', 'expired')),
  responded_at timestamptz,
  foreign key (chapter_id, decision_id) references hub.decisions(chapter_id, id) on delete cascade
);

-- ───────────────────────────── Communications and operations ─────────────────────────────

create table hub.notifications (
  id         uuid primary key default gen_random_uuid(),
  chapter_id uuid not null references hub.chapters(id),
  user_id    uuid not null references hub_auth.users(id) on delete cascade,
  kind       text not null,
  title      text not null,
  body       text not null default '',
  link       text,
  read_at    timestamptz,
  created_at timestamptz not null default now()
);
create index on hub.notifications (user_id, created_at desc);

create table hub.outbound_emails (
  id                  uuid primary key default gen_random_uuid(),
  chapter_id          uuid not null references hub.chapters(id),
  to_email            text not null check (to_email = lower(to_email)),
  to_user_id          uuid references hub_auth.users(id) on delete cascade,
  template            text not null,
  subject             text not null,
  body_text           text not null,
  priority            integer not null check (priority between 0 and 3),
  status              text not null default 'queued'
                      check (status in ('queued', 'sending', 'sent', 'failed', 'deferred', 'manual', 'manually_sent', 'cancelled')),
  idempotency_key     text not null unique,
  provider            text,
  provider_message_id text,
  attempts            integer not null default 0,
  last_error          text,
  scheduled_for       timestamptz not null default now(),
  sent_at             timestamptz,
  created_at          timestamptz not null default now()
);
create index on hub.outbound_emails (status, priority, scheduled_for);

create table hub.jobs (
  id           uuid primary key default gen_random_uuid(),
  chapter_id   uuid not null references hub.chapters(id),
  kind         text not null,
  run_at       timestamptz not null,
  payload      jsonb not null default '{}'::jsonb,
  status       text not null default 'pending' check (status in ('pending', 'running', 'done', 'failed', 'cancelled')),
  attempts     integer not null default 0,
  locked_until timestamptz,
  last_error   text,
  unique_key   text unique,
  created_at   timestamptz not null default now(),
  finished_at  timestamptz
);
create index on hub.jobs (status, run_at);

create table hub.video_usage_ledger (
  id                  uuid primary key default gen_random_uuid(),
  chapter_id          uuid not null references hub.chapters(id),
  period              text not null,
  interview_id        uuid,
  kind                text not null check (kind in ('reservation', 'actual', 'release', 'adjustment')),
  participant_minutes integer not null,
  note                text,
  created_at          timestamptz not null default now()
);

-- ───────────────────────────── Privacy and compliance ─────────────────────────────

create table hub.privacy_notices (
  id           uuid primary key default gen_random_uuid(),
  chapter_id   uuid not null references hub.chapters(id),
  version      text not null,
  audience     text not null check (audience in ('applicant', 'teen', 'guardian')),
  title        text not null,
  body_md      text not null,
  status       text not null default 'draft' check (status in ('draft', 'approved')),
  approved_ref text,
  created_at   timestamptz not null default now(),
  unique (chapter_id, version, audience)
);

create table hub.consent_records (
  id              uuid primary key default gen_random_uuid(),
  chapter_id      uuid not null references hub.chapters(id),
  user_id         uuid references hub_auth.users(id) on delete cascade,
  kind            text not null check (kind in ('privacy_notice', 'guardian_ack', 'staff_confidentiality')),
  notice_version  text not null,
  given_at        timestamptz not null default now(),
  revoked_at      timestamptz,
  meta            jsonb not null default '{}'::jsonb
);

create table hub.retention_policies (
  id                 uuid primary key default gen_random_uuid(),
  chapter_id         uuid not null references hub.chapters(id),
  data_class         text not null,
  description        text not null,
  keep_days          integer not null check (keep_days > 0),
  mode               text not null default 'report_only' check (mode in ('report_only', 'active')),
  adviser_review_ref text,
  activated_by       uuid,
  activated_at       timestamptz,
  unique (chapter_id, data_class),
  check (mode = 'report_only' or (adviser_review_ref is not null and length(trim(adviser_review_ref)) >= 5))
);

create table hub.retention_reports (
  id         uuid primary key default gen_random_uuid(),
  chapter_id uuid not null references hub.chapters(id),
  run_at     timestamptz not null default now(),
  findings   jsonb not null
);

create table hub.deletion_requests (
  id                uuid primary key default gen_random_uuid(),
  chapter_id        uuid not null references hub.chapters(id),
  subject_user_id   uuid,
  requested_via     text not null check (requested_via in ('applicant', 'staff_logged')),
  requester_note    text,
  status            text not null default 'received' check (status in ('received', 'completed', 'rejected')),
  due_at            timestamptz not null default now() + interval '30 days',
  completed_at      timestamptz,
  processed_by      uuid,
  outcome_note      text,
  created_at        timestamptz not null default now()
);

create table hub.deletion_tombstones (
  subject_hash text primary key,
  deleted_at   timestamptz not null default now()
);

create table hub.audit_events (
  id            bigint generated always as identity primary key,
  chapter_id    uuid,
  actor_user_id uuid,
  actor_kind    text,
  action        text not null,
  target_type   text,
  target_id     text,
  metadata      jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now()
);
create index on hub.audit_events (chapter_id, created_at desc);

create table hub.backup_runs (
  id          uuid primary key default gen_random_uuid(),
  chapter_id  uuid references hub.chapters(id),
  kind        text not null check (kind in ('backup', 'restore_drill')),
  status      text not null check (status in ('succeeded', 'failed')),
  summary     jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);

reset role;
