-- 0010 — Passwords, interview requests and team notification emails.
--
-- Sign-in becomes: email + password, then a 6-digit code emailed to that address (valid 1 minute).
--   • hub_auth.users gains a scrypt password hash (never the password itself).
--   • hub_auth.login_challenges records that the password step passed, so a code can only be sent,
--     resent or used after it. The browser holds only a random token in an httpOnly cookie; the
--     database stores its hash. For sign-up the challenge also holds the new password's hash until
--     the email is verified.
-- Applicants request an interview after submitting; the team approves (which invites them to pick a
-- time) or declines. Requests are emailed to the addresses in the notification_emails setting.

-- ───────────── Sign-in ─────────────
alter table hub_auth.users
  add column password_hash       text,
  add column password_changed_at timestamptz,
  add column email_verified_at   timestamptz;

alter table hub_auth.email_codes drop constraint email_codes_purpose_check;
alter table hub_auth.email_codes add constraint email_codes_purpose_check
  check (purpose in ('sign_in', 'step_up', 'sign_up', 'password_reset'));

create table hub_auth.login_challenges (
  id           uuid primary key default gen_random_uuid(),
  purpose      text not null check (purpose in ('sign_in', 'sign_up', 'password_reset')),
  email        text not null check (email = lower(email)),
  user_id      uuid references hub_auth.users(id) on delete cascade,
  token_hash   text not null unique,
  pending_hash text,
  verified_at  timestamptz,
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null,
  consumed_at  timestamptz
);
create index on hub_auth.login_challenges (email, purpose, created_at desc);

alter table hub_auth.login_challenges enable row level security;
alter table hub_auth.login_challenges force row level security;
create policy auth_rt_all on hub_auth.login_challenges for all to hub_auth_rt using (true) with check (true);
grant select, insert, update, delete on hub_auth.login_challenges to hub_auth_rt;
grant select on hub_auth.login_challenges to hub_backup_ro;
grant all on hub_auth.login_challenges to hub_definer;

-- ───────────── Applicants may apply to more departments ─────────────
alter table hub.cycles drop constraint cycles_max_department_choices_check;
alter table hub.cycles add constraint cycles_max_department_choices_check check (max_department_choices between 1 and 10);

-- ───────────── What applicants see about hearing back ─────────────
alter table hub.cycles add column hear_back_note text not null
  default 'We''ll email you after your interview, usually within two weeks.'
  check (length(hear_back_note) between 1 and 500);

-- ───────────── Interview requests ─────────────
create table hub.interview_requests (
  id              uuid primary key default gen_random_uuid(),
  chapter_id      uuid not null,
  application_id  uuid not null,
  preferred_times text not null check (length(preferred_times) between 3 and 1000),
  format          text not null check (format in ('online', 'in_person', 'either')),
  notes           text check (notes is null or length(notes) <= 1000),
  status          text not null default 'pending' check (status in ('pending', 'approved', 'declined')),
  decision_note   text check (decision_note is null or length(decision_note) <= 1000),
  decided_by      uuid,
  decided_at      timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  foreign key (chapter_id, application_id) references hub.applications(chapter_id, id) on delete cascade,
  unique (application_id),
  unique (chapter_id, id)
);
create index on hub.interview_requests (chapter_id, status, created_at);

alter table hub.interview_requests enable row level security;
alter table hub.interview_requests force row level security;
grant select on hub.interview_requests to hub_applicant_rt, hub_staff_rt;
grant select on hub.interview_requests to hub_backup_ro;
grant all on hub.interview_requests to hub_definer;
create policy ireq_applicant_read on hub.interview_requests for select to hub_applicant_rt
  using (chapter_id = hub.chapter() and hub.owns_application(application_id));
create policy ireq_staff_read on hub.interview_requests for select to hub_staff_rt
  using (chapter_id = hub.chapter() and hub.can_see_application(application_id));

grant create on schema hub to hub_definer;
set role hub_definer;

create function hub.request_interview(p_app uuid, p_preferred text, p_format text, p_notes text) returns uuid
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  a hub.applications;
  r hub.interview_requests;
  v_pref text := left(trim(coalesce(p_preferred, '')), 1000);
  v_notes text := nullif(left(trim(coalesce(p_notes, '')), 1000), '');
begin
  if hub.actor_kind() <> 'applicant' or hub.uid() is null then raise exception 'not_authorized'; end if;
  select * into a from hub.applications where id = p_app and chapter_id = hub.chapter() for update;
  if not found or a.applicant_user_id <> hub.uid() then raise exception 'not_found'; end if;
  if a.status <> 'submitted' then raise exception 'invalid_state: submit your application first'; end if;
  if p_format not in ('online', 'in_person', 'either') then raise exception 'validation: choose online, in person or either'; end if;
  if length(v_pref) < 3 then raise exception 'validation: tell us which days and times work for you'; end if;

  select * into r from hub.interview_requests where application_id = p_app for update;
  if found then
    if r.status <> 'pending' then raise exception 'invalid_state: this request has already been answered'; end if;
    update hub.interview_requests set preferred_times = v_pref, format = p_format, notes = v_notes, updated_at = now() where id = r.id;
    perform hub.audit('interview.request_updated', 'application', p_app::text);
    return r.id;
  end if;

  insert into hub.interview_requests (chapter_id, application_id, preferred_times, format, notes)
  values (a.chapter_id, p_app, v_pref, p_format, v_notes) returning * into r;
  perform hub.notify_role('president', 'interview.requested', 'New interview request', 'An applicant asked for an interview.', '/hub/requests');
  perform hub.notify_role('coordinator', 'interview.requested', 'New interview request', 'An applicant asked for an interview.', '/hub/requests');
  perform hub.audit('interview.requested', 'application', p_app::text);
  return r.id;
end;
$$;

create function hub.decide_interview_request(p_request uuid, p_approve boolean, p_note text) returns void
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  r hub.interview_requests;
  v_applicant uuid;
  v_note text := nullif(left(trim(coalesce(p_note, '')), 1000), '');
begin
  if hub.actor_kind() <> 'staff' or hub.uid() is null then raise exception 'not_authorized'; end if;
  select * into r from hub.interview_requests where id = p_request and chapter_id = hub.chapter() for update;
  if not found or not hub.can_see_application(r.application_id) then raise exception 'not_found'; end if;
  if not (hub.has_any_role(array['president', 'coordinator'])
          or (not hub.is_conflicted(r.application_id) and hub.lead_department_ids() && hub.application_department_ids(r.application_id))) then
    raise exception 'not_authorized';
  end if;
  if r.status <> 'pending' then raise exception 'invalid_state: this request has already been answered'; end if;

  update hub.interview_requests
     set status = case when p_approve then 'approved' else 'declined' end,
         decision_note = v_note, decided_by = hub.uid(), decided_at = now(), updated_at = now()
   where id = r.id;
  if p_approve then
    perform hub.set_stage(r.application_id, 'interview', 'Interview request approved'); -- also notifies the applicant
  else
    select applicant_user_id into v_applicant from hub.applications where id = r.application_id;
    perform hub.notify(v_applicant, 'interview.request_declined', 'About your interview request',
                       coalesce(v_note, 'The recruitment team can''t offer an interview this round.'), '/portal/interview');
  end if;
  perform hub.audit(case when p_approve then 'interview.request_approved' else 'interview.request_declined' end,
                    'application', r.application_id::text);
end;
$$;

create function hub.set_notification_emails(p_emails text[]) returns void
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  v_clean text[];
begin
  if hub.actor_kind() <> 'staff' or not hub.has_any_role(array['super_admin', 'president']) then
    raise exception 'not_authorized';
  end if;
  select coalesce(array_agg(distinct lower(trim(e))), '{}') into v_clean from unnest(coalesce(p_emails, '{}')) e where trim(e) <> '';
  if cardinality(v_clean) > 5 then raise exception 'validation: up to 5 addresses'; end if;
  if exists (select 1 from unnest(v_clean) e where e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') then
    raise exception 'validation: one of the addresses is not a valid email';
  end if;
  insert into hub.platform_settings (chapter_id, key, value, updated_by)
  values (hub.chapter(), 'notification_emails', to_jsonb(v_clean), hub.uid())
  on conflict (chapter_id, key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now();
  perform hub.audit('settings.notification_emails_changed', 'chapter', hub.chapter()::text, jsonb_build_object('count', cardinality(v_clean)));
end;
$$;

revoke execute on function hub.request_interview(uuid, text, text, text), hub.decide_interview_request(uuid, boolean, text),
  hub.set_notification_emails(text[]) from public;
grant execute on function hub.request_interview(uuid, text, text, text) to hub_applicant_rt;
grant execute on function hub.decide_interview_request(uuid, boolean, text), hub.set_notification_emails(text[]) to hub_staff_rt;

reset role;
revoke create on schema hub from hub_definer;
