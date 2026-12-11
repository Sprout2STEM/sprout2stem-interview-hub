-- 0014 — Open interview requests and a password-protected /admin (owner's decision, 2026-12-11).
--
-- • Anyone can request an interview without an account. A request stores the applicant's details and
--   their answers to the open round's published questions (the shared ones plus their department's),
--   with each question's label copied in, so later edits to the form don't change old requests.
--   Requests are written only by hub.submit_open_request, which re-checks every answer.
-- • The team reads requests at /admin with one shared password. Its scrypt hash and the admin
--   sessions live in hub_auth. Every admin function takes the session's token hash and refuses unless
--   that session is live, so the database itself refuses requests without a signed-in admin.
-- • Nothing about anyone under 13 reaches the database: the age check happens before the form.

-- ───────────── Admin password and sessions (schema hub_auth) ─────────────

create table hub_auth.admin_password (
  id            boolean primary key default true check (id),
  password_hash text not null,
  changed_at    timestamptz not null default now()
);

create table hub_auth.admin_sessions (
  id          uuid primary key default gen_random_uuid(),
  token_hash  text not null unique,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null,
  revoked_at  timestamptz
);

do $$
declare t text;
begin
  foreach t in array array['admin_password', 'admin_sessions'] loop
    execute format('alter table hub_auth.%I enable row level security', t);
    execute format('alter table hub_auth.%I force row level security', t);
    execute format('create policy auth_rt_all on hub_auth.%I for all to hub_auth_rt using (true) with check (true)', t);
    execute format('grant select, insert, update, delete on hub_auth.%I to hub_auth_rt', t);
    execute format('grant select on hub_auth.%I to hub_backup_ro', t);
    execute format('grant all on hub_auth.%I to hub_definer', t);
  end loop;
end $$;

alter table hub_auth.email_codes drop constraint email_codes_purpose_check;
alter table hub_auth.email_codes add constraint email_codes_purpose_check
  check (purpose in ('sign_in', 'step_up', 'sign_up', 'password_reset', 'admin_setup'));
alter table hub_auth.login_challenges drop constraint login_challenges_purpose_check;
alter table hub_auth.login_challenges add constraint login_challenges_purpose_check
  check (purpose in ('sign_in', 'sign_up', 'password_reset', 'admin_setup'));

-- ───────────── Open requests ─────────────

create table hub.open_requests (
  id                     uuid primary key default gen_random_uuid(),
  chapter_id             uuid not null references hub.chapters(id),
  cycle_id               uuid not null,
  form_version_id        uuid not null,
  track_id               uuid not null,
  reference              bigint not null unique,
  first_name             text not null check (length(first_name) between 1 and 100),
  last_name              text not null check (length(last_name) between 1 and 100),
  email                  text not null check (email = lower(email) and position('@' in email) > 1 and length(email) <= 254),
  grade                  text not null check (length(grade) between 1 and 40),
  school                 text check (school is null or length(school) <= 200),
  age_group              text not null check (age_group in ('13_17', '18_plus')),
  guardian_email         text check (guardian_email is null or (guardian_email = lower(guardian_email) and position('@' in guardian_email) > 1)),
  available_times        text not null check (length(available_times) between 3 and 1000),
  answers                jsonb not null default '[]'::jsonb,
  privacy_notice_version text,
  -- A random key from the form, so a double click or a resent form stores the request only once.
  submission_key         text unique check (submission_key is null or length(submission_key) between 16 and 64),
  handled_at             timestamptz,
  created_at             timestamptz not null default now(),
  check (age_group = '18_plus' or guardian_email is not null),
  foreign key (chapter_id, cycle_id) references hub.cycles(chapter_id, id),
  foreign key (chapter_id, form_version_id) references hub.form_versions(chapter_id, id),
  foreign key (chapter_id, track_id) references hub.tracks(chapter_id, id)
);
create index on hub.open_requests (chapter_id, created_at desc);

alter table hub.open_requests enable row level security;
alter table hub.open_requests force row level security;
-- No runtime role reads or writes the table directly; everything goes through the functions below.
grant all on hub.open_requests to hub_definer;
grant select on hub.open_requests to hub_backup_ro;

-- Reference numbers continue the Applicant ID sequence (S2S-0001…), so a number is never reused.
do $$
begin
  execute format('grant usage on sequence %s to hub_definer', pg_get_serial_sequence('hub.applications', 'applicant_number'));
end $$;

grant create on schema hub to hub_definer;
set role hub_definer;

/** Stores one interview request after checking every field and answer against the open round's form. */
create function hub.submit_open_request(
  p_track uuid, p_first text, p_last text, p_email text, p_grade text, p_school text, p_age_group text,
  p_guardian text, p_times text, p_answers jsonb, p_notice text, p_key text default null
) returns table (id uuid, reference bigint)
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  v_chapter uuid := hub.chapter();
  c hub.cycles;
  v_form uuid;
  q record;
  v_value jsonb;
  v_text text;
  v_answers jsonb := '[]'::jsonb;
  v_known uuid[] := '{}';
  v_key text;
  v_email text := lower(trim(coalesce(p_email, '')));
  v_guardian text := nullif(lower(trim(coalesce(p_guardian, ''))), '');
  v_row hub.open_requests;
begin
  if hub.actor_kind() <> 'applicant' or hub.uid() is not null or v_chapter is null then raise exception 'not_authorized'; end if;
  if p_key is not null and (length(p_key) not between 16 and 64) then raise exception 'validation: reload the page and try again'; end if;
  -- The same form sent twice: answer with the request that was already stored.
  if p_key is not null then
    return query select r.id, r.reference from hub.open_requests r where r.submission_key = p_key and r.chapter_id = v_chapter;
    if found then return; end if;
  end if;

  select * into c from hub.cycles
   where chapter_id = v_chapter and status = 'open'
     and (opens_at is null or opens_at <= now()) and (closes_at is null or closes_at > now())
   order by opens_at nulls last limit 1;
  if not found then raise exception 'closed: interview requests aren''t open right now'; end if;
  select fv.id into v_form from hub.form_versions fv where fv.cycle_id = c.id and fv.status = 'published';
  if v_form is null then raise exception 'closed: interview requests aren''t open right now'; end if;
  if not exists (select 1 from hub.tracks t where t.id = p_track and t.cycle_id = c.id and t.status = 'active') then
    raise exception 'validation: choose a department';
  end if;

  if length(trim(coalesce(p_first, ''))) not between 1 and 100 or length(trim(coalesce(p_last, ''))) not between 1 and 100 then
    raise exception 'validation: enter your first and last name';
  end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 254 then raise exception 'validation: enter a valid email address'; end if;
  if length(trim(coalesce(p_grade, ''))) not between 1 and 40 then raise exception 'validation: enter your grade'; end if;
  if p_age_group not in ('13_17', '18_plus') then raise exception 'validation: choose your age group'; end if;
  if p_age_group = '13_17' and (v_guardian is null or v_guardian !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') then
    raise exception 'validation: enter a parent or guardian email';
  end if;
  if length(trim(coalesce(p_times, ''))) not between 3 and 1000 then raise exception 'validation: tell us which days and times work for you'; end if;
  if jsonb_typeof(coalesce(p_answers, '{}'::jsonb)) <> 'object' then raise exception 'validation: answers must be an object'; end if;

  for q in
    select fq.id, fq.kind, fq.label, fq.required, fq.options, fq.max_length
      from hub.form_questions fq
     where fq.form_version_id = v_form and (fq.track_id is null or fq.track_id = p_track)
     order by fq.position
  loop
    v_known := v_known || q.id;
    v_value := p_answers -> q.id::text;
    if v_value is null or v_value = 'null'::jsonb or v_value = '""'::jsonb or v_value = '[]'::jsonb then
      if q.required then raise exception 'validation: answer "%"', q.label; end if;
      continue;
    end if;
    if q.kind = 'multi_choice' then
      if jsonb_typeof(v_value) <> 'array' or exists (
        select 1 from jsonb_array_elements(v_value) e where jsonb_typeof(e) <> 'string' or not (q.options ? (e #>> '{}'))
      ) then raise exception 'validation: choose from the options for "%"', q.label; end if;
    else
      if jsonb_typeof(v_value) <> 'string' then raise exception 'validation: "%" needs a text answer', q.label; end if;
      v_text := v_value #>> '{}';
      if q.kind = 'single_choice' and not (q.options ? v_text) then raise exception 'validation: choose one of the options for "%"', q.label; end if;
      if q.kind = 'yes_no' and v_text not in ('yes', 'no') then raise exception 'validation: answer yes or no for "%"', q.label; end if;
      if q.kind = 'url' and (v_text !~ '^https?://\S+$' or length(v_text) > 500) then
        raise exception 'validation: enter a full link starting with https:// for "%"', q.label;
      end if;
      -- Same limits as the application form: the question's own, else 3,000 (long) or 300 characters.
      if length(v_text) > coalesce(q.max_length, case when q.kind = 'long_text' then 3000 else 300 end) then
        raise exception 'validation: "%" is too long', q.label;
      end if;
    end if;
    v_answers := v_answers || jsonb_build_object('question_id', q.id, 'label', q.label, 'kind', q.kind, 'answer', v_value);
  end loop;

  for v_key in select jsonb_object_keys(p_answers) loop
    if v_key !~ '^[0-9a-f-]{36}$' or not (v_key::uuid = any (v_known)) then
      raise exception 'validation: the form changed; reload the page and try again';
    end if;
  end loop;

  insert into hub.open_requests (chapter_id, cycle_id, form_version_id, track_id, reference, first_name, last_name, email, grade,
                                 school, age_group, guardian_email, available_times, answers, privacy_notice_version, submission_key)
  values (v_chapter, c.id, v_form, p_track, nextval(pg_get_serial_sequence('hub.applications', 'applicant_number')),
          trim(p_first), trim(p_last), v_email, trim(p_grade), nullif(left(trim(coalesce(p_school, '')), 200), ''), p_age_group,
          v_guardian, left(trim(p_times), 1000), v_answers, nullif(left(coalesce(p_notice, ''), 40), ''), p_key)
  on conflict (submission_key) do nothing
  returning * into v_row;
  if v_row.id is null then
    -- Lost a race with the same form sent at the same moment: return the stored one.
    return query select r.id, r.reference from hub.open_requests r where r.submission_key = p_key and r.chapter_id = v_chapter;
    return;
  end if;
  return query select v_row.id, v_row.reference;
end;
$$;

/** True when p_hash belongs to an admin session that hasn't expired or been revoked. */
create function hub.admin_session_ok(p_hash text) returns boolean
language sql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
  select exists (select 1 from hub_auth.admin_sessions
                  where token_hash = p_hash and revoked_at is null and expires_at > now())
$$;

create function hub.admin_list_requests(p_hash text, p_only_new boolean)
returns table (id uuid, reference bigint, first_name text, last_name text, email text, grade text,
               department text, available_times text, handled_at timestamptz, created_at timestamptz)
language plpgsql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
begin
  if not hub.admin_session_ok(p_hash) then raise exception 'not_authorized'; end if;
  return query
    select r.id, r.reference, r.first_name, r.last_name, r.email, r.grade, d.name, r.available_times, r.handled_at, r.created_at
      from hub.open_requests r
      join hub.tracks t on t.id = r.track_id
      join hub.departments d on d.id = t.department_id
     where r.chapter_id = hub.chapter() and (not p_only_new or r.handled_at is null)
     order by r.created_at desc
     limit 500;
end;
$$;

create function hub.admin_get_request(p_hash text, p_id uuid)
returns table (id uuid, reference bigint, first_name text, last_name text, email text, grade text, school text,
               age_group text, guardian_email text, department text, available_times text, answers jsonb,
               privacy_notice_version text, handled_at timestamptz, created_at timestamptz)
language plpgsql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
begin
  if not hub.admin_session_ok(p_hash) then raise exception 'not_authorized'; end if;
  return query
    select r.id, r.reference, r.first_name, r.last_name, r.email, r.grade, r.school, r.age_group, r.guardian_email,
           d.name, r.available_times, r.answers, r.privacy_notice_version, r.handled_at, r.created_at
      from hub.open_requests r
      join hub.tracks t on t.id = r.track_id
      join hub.departments d on d.id = t.department_id
     where r.id = p_id and r.chapter_id = hub.chapter();
end;
$$;

create function hub.admin_set_handled(p_hash text, p_id uuid, p_handled boolean) returns void
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
begin
  if not hub.admin_session_ok(p_hash) then raise exception 'not_authorized'; end if;
  update hub.open_requests set handled_at = case when p_handled then coalesce(handled_at, now()) end
   where id = p_id and chapter_id = hub.chapter();
end;
$$;

create function hub.admin_delete_request(p_hash text, p_id uuid) returns void
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
begin
  if not hub.admin_session_ok(p_hash) then raise exception 'not_authorized'; end if;
  delete from hub.open_requests where id = p_id and chapter_id = hub.chapter();
end;
$$;

revoke execute on function
  hub.submit_open_request(uuid, text, text, text, text, text, text, text, text, jsonb, text, text),
  hub.admin_session_ok(text),
  hub.admin_list_requests(text, boolean),
  hub.admin_get_request(text, uuid),
  hub.admin_set_handled(text, uuid, boolean),
  hub.admin_delete_request(text, uuid)
from public;
grant execute on function
  hub.submit_open_request(uuid, text, text, text, text, text, text, text, text, jsonb, text, text),
  hub.admin_list_requests(text, boolean),
  hub.admin_get_request(text, uuid),
  hub.admin_set_handled(text, uuid, boolean),
  hub.admin_delete_request(text, uuid)
to hub_applicant_rt;

reset role;
revoke create on schema hub from hub_definer;
