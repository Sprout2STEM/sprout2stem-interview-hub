-- 0003 — Functions
-- Context helpers read per-transaction settings set by the server (app.user_id, app.chapter_id,
-- app.actor_kind). Policy helpers and guarded workflows are SECURITY DEFINER functions owned by
-- hub_definer (NOLOGIN, BYPASSRLS) so that permission lookups do not recurse through policies.
-- Every definer function pins search_path and re-checks the caller's identity and role itself.

grant all on all tables in schema hub to hub_definer;
grant all on all tables in schema hub_auth to hub_definer;
grant usage, select on all sequences in schema hub to hub_definer;
grant create on schema hub to hub_definer;

set role hub_definer;

-- ───────────── Context ─────────────

create function hub.uid() returns uuid language sql stable
as $$ select nullif(current_setting('app.user_id', true), '')::uuid $$;

create function hub.chapter() returns uuid language sql stable
as $$ select nullif(current_setting('app.chapter_id', true), '')::uuid $$;

create function hub.actor_kind() returns text language sql stable
as $$ select coalesce(nullif(current_setting('app.actor_kind', true), ''), 'unknown') $$;

-- ───────────── Policy helpers ─────────────

create function hub.my_staff_id() returns uuid
language sql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
  select sm.id from hub.staff_members sm
  where sm.user_id = hub.uid() and sm.chapter_id = hub.chapter() and sm.status = 'active'
$$;

create function hub.has_role(p_role text, p_department uuid default null) returns boolean
language sql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
  select exists (
    select 1 from hub.role_assignments ra
    join hub.staff_members sm on sm.id = ra.staff_member_id
    where sm.user_id = hub.uid() and sm.chapter_id = hub.chapter() and sm.status = 'active'
      and ra.role = p_role and ra.revoked_at is null
      and (ra.expires_at is null or ra.expires_at > now())
      and (p_department is null or ra.department_id is null or ra.department_id = p_department)
  )
$$;

create function hub.has_any_role(p_roles text[]) returns boolean
language sql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
  select exists (
    select 1 from hub.role_assignments ra
    join hub.staff_members sm on sm.id = ra.staff_member_id
    where sm.user_id = hub.uid() and sm.chapter_id = hub.chapter() and sm.status = 'active'
      and ra.role = any (p_roles) and ra.revoked_at is null
      and (ra.expires_at is null or ra.expires_at > now())
  )
$$;

create function hub.is_chapter_staff() returns boolean
language sql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$ select hub.my_staff_id() is not null $$;

create function hub.lead_department_ids() returns uuid[]
language sql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
  select coalesce(array_agg(ra.department_id), '{}')
  from hub.role_assignments ra
  join hub.staff_members sm on sm.id = ra.staff_member_id
  where sm.user_id = hub.uid() and sm.chapter_id = hub.chapter() and sm.status = 'active'
    and ra.role = 'department_lead' and ra.revoked_at is null
    and (ra.expires_at is null or ra.expires_at > now())
$$;

create function hub.has_breakglass() returns boolean
language sql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
  select exists (
    select 1 from hub.access_grants g
    where g.staff_member_id = hub.my_staff_id() and g.chapter_id = hub.chapter()
      and g.scope = 'break_glass' and g.revoked_at is null and g.expires_at > now()
  )
$$;

create function hub.has_eval_grant(p_cycle uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
  select hub.has_breakglass() or exists (
    select 1 from hub.access_grants g
    where g.staff_member_id = hub.my_staff_id() and g.chapter_id = hub.chapter()
      and g.scope = 'evaluations' and g.cycle_id = p_cycle
      and g.revoked_at is null and g.expires_at > now()
  )
$$;

create function hub.application_cycle(p_app uuid) returns uuid
language sql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$ select a.cycle_id from hub.applications a where a.id = p_app $$;

create function hub.application_department_ids(p_app uuid) returns uuid[]
language sql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
  select coalesce(array_agg(t.department_id), '{}')
  from hub.application_choices c join hub.tracks t on t.id = c.track_id
  where c.application_id = p_app
$$;

create function hub.is_conflicted(p_app uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
  select exists (
    select 1 from hub.conflict_declarations cd
    where cd.application_id = p_app and cd.staff_member_id = hub.my_staff_id()
  )
$$;

create function hub.is_assigned(p_interview uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
  select exists (
    select 1 from hub.interview_assignments ia
    where ia.interview_id = p_interview and ia.staff_member_id = hub.my_staff_id()
  )
$$;

create function hub.interview_application(p_interview uuid) returns uuid
language sql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$ select i.application_id from hub.interviews i where i.id = p_interview $$;

create function hub.has_submitted_scorecard(p_interview uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
  select exists (
    select 1 from hub.scorecards s
    where s.interview_id = p_interview and s.staff_member_id = hub.my_staff_id() and s.status = 'submitted'
  )
$$;

create function hub.owns_application(p_app uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
  select hub.uid() is not null and exists (
    select 1 from hub.applications a where a.id = p_app and a.applicant_user_id = hub.uid()
  )
$$;

create function hub.cycle_is_public(p_cycle uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
  select exists (
    select 1 from hub.cycles c
    where c.id = p_cycle and c.status in ('open', 'reviewing', 'interviewing', 'deliberating', 'decided')
  )
$$;

create function hub.application_editable(p_app uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
  select exists (
    select 1 from hub.applications a join hub.cycles c on c.id = a.cycle_id
    where a.id = p_app and a.applicant_user_id = hub.uid() and a.status <> 'withdrawn'
      and c.status = 'open' and (c.closes_at is null or now() < c.closes_at)
  )
$$;

create function hub.can_see_application(p_app uuid) returns boolean
language plpgsql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  v_chapter uuid;
begin
  if hub.uid() is null or hub.chapter() is null then
    return false;
  end if;
  select a.chapter_id into v_chapter from hub.applications a where a.id = p_app;
  if v_chapter is null or v_chapter <> hub.chapter() then
    return false;
  end if;
  if hub.has_any_role(array['president', 'coordinator']) or hub.has_breakglass() then
    return true;
  end if;
  if hub.is_conflicted(p_app) then
    return false;
  end if;
  if hub.lead_department_ids() && hub.application_department_ids(p_app) then
    return true;
  end if;
  return exists (
    select 1 from hub.interviews i join hub.interview_assignments ia on ia.interview_id = i.id
    where i.application_id = p_app and i.status <> 'cancelled' and ia.staff_member_id = hub.my_staff_id()
  );
end;
$$;

-- Leadership-level access to all evaluation records for an application.
create function hub.can_see_evaluations(p_app uuid) returns boolean
language plpgsql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  v_chapter uuid;
begin
  if hub.uid() is null or hub.chapter() is null then
    return false;
  end if;
  select a.chapter_id into v_chapter from hub.applications a where a.id = p_app;
  if v_chapter is null or v_chapter <> hub.chapter() then
    return false;
  end if;
  if hub.has_role('president') or hub.has_eval_grant(hub.application_cycle(p_app)) then
    return true;
  end if;
  if hub.is_conflicted(p_app) then
    return false;
  end if;
  return hub.lead_department_ids() && hub.application_department_ids(p_app);
end;
$$;

-- An interviewer may read panel material for an interview only after submitting their own scorecard.
create function hub.can_see_panel_material(p_interview uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
  select hub.is_assigned(p_interview)
     and hub.has_submitted_scorecard(p_interview)
     and not hub.is_conflicted(hub.interview_application(p_interview))
$$;

create function hub.launch_ready(p_chapter uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
  select coalesce((select value #>> '{}' from hub.platform_settings where chapter_id = p_chapter and key = 'data_mode'), 'synthetic') = 'synthetic'
      or coalesce((select (value ->> 'approved')::boolean from hub.platform_settings where chapter_id = p_chapter and key = 'adviser_launch_approval'), false)
$$;

-- ───────────── Audit, notifications, email queue ─────────────

create function hub.audit(p_action text, p_target_type text default null, p_target_id text default null, p_metadata jsonb default '{}'::jsonb)
returns void
language sql security definer set search_path = pg_catalog, hub, pg_temp
as $$
  insert into hub.audit_events (chapter_id, actor_user_id, actor_kind, action, target_type, target_id, metadata)
  values (hub.chapter(), hub.uid(), hub.actor_kind(), p_action, p_target_type, p_target_id, coalesce(p_metadata, '{}'::jsonb))
$$;

create function hub.notify(p_user uuid, p_kind text, p_title text, p_body text default '', p_link text default null)
returns void
language sql security definer set search_path = pg_catalog, hub, pg_temp
as $$
  insert into hub.notifications (chapter_id, user_id, kind, title, body, link)
  values (hub.chapter(), p_user, p_kind, p_title, coalesce(p_body, ''), p_link)
$$;

create function hub.notify_role(p_role text, p_kind text, p_title text, p_body text default '', p_link text default null)
returns void
language sql security definer set search_path = pg_catalog, hub, pg_temp
as $$
  insert into hub.notifications (chapter_id, user_id, kind, title, body, link)
  select distinct hub.chapter(), sm.user_id, p_kind, p_title, coalesce(p_body, ''), p_link
  from hub.role_assignments ra join hub.staff_members sm on sm.id = ra.staff_member_id
  where sm.chapter_id = hub.chapter() and sm.status = 'active' and ra.role = p_role
    and ra.revoked_at is null and (ra.expires_at is null or ra.expires_at > now())
$$;

create function hub.enqueue_email(
  p_to_email text, p_to_user uuid, p_template text, p_subject text, p_body text,
  p_priority integer, p_key text, p_scheduled_for timestamptz default now()
) returns uuid
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  v_id uuid;
begin
  if hub.chapter() is null then
    raise exception 'missing_context';
  end if;
  if hub.actor_kind() = 'applicant' and p_to_user is distinct from hub.uid() then
    raise exception 'not_authorized';
  end if;
  insert into hub.outbound_emails (chapter_id, to_email, to_user_id, template, subject, body_text, priority, idempotency_key, scheduled_for)
  values (hub.chapter(), lower(p_to_email), p_to_user, p_template, p_subject, p_body, p_priority, p_key, coalesce(p_scheduled_for, now()))
  on conflict (idempotency_key) do nothing
  returning id into v_id;
  if v_id is null then
    select e.id into v_id from hub.outbound_emails e where e.idempotency_key = p_key;
  end if;
  return v_id;
end;
$$;

-- ───────────── Applications ─────────────

create function hub.submit_application(p_app uuid) returns void
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  a hub.applications;
  c hub.cycles;
  v_choices integer;
  v_unranked integer;
  v_missing integer;
begin
  select * into a from hub.applications where id = p_app and applicant_user_id = hub.uid() for update;
  if not found then raise exception 'not_found'; end if;
  if a.status = 'withdrawn' then raise exception 'invalid_state: withdrawn'; end if;
  select * into c from hub.cycles where id = a.cycle_id;
  if c.status <> 'open' or (c.closes_at is not null and now() >= c.closes_at) then
    raise exception 'invalid_state: closed';
  end if;
  select count(*), count(*) filter (where rank is null) into v_choices, v_unranked
  from hub.application_choices where application_id = p_app;
  if v_choices < 1 or v_choices > c.max_department_choices then
    raise exception 'validation: choices';
  end if;
  if c.choices_ranked and v_unranked > 0 then
    raise exception 'validation: ranking';
  end if;
  select count(*) into v_missing
  from hub.form_questions q
  where q.form_version_id = a.form_version_id and q.required
    and (q.track_id is null or q.track_id in (select track_id from hub.application_choices where application_id = p_app))
    and not exists (
      select 1 from hub.application_answers ans
      where ans.application_id = p_app and ans.question_id = q.id
        and ans.value not in ('null'::jsonb, '""'::jsonb, '[]'::jsonb)
    );
  if v_missing > 0 then
    raise exception 'validation: % required answers missing', v_missing;
  end if;
  if (select privacy_accepted_at from hub.applicant_profiles where user_id = hub.uid()) is null then
    raise exception 'validation: privacy';
  end if;

  update hub.applications
     set status = 'submitted', submitted_at = coalesce(submitted_at, now()), updated_at = now()
   where id = p_app;

  insert into hub.application_revisions (chapter_id, application_id, snapshot)
  values (a.chapter_id, p_app, jsonb_build_object(
    'answers', coalesce((select jsonb_object_agg(question_id::text, value) from hub.application_answers where application_id = p_app), '{}'::jsonb),
    'choices', coalesce((select jsonb_agg(jsonb_build_object('track_id', track_id, 'rank', rank) order by rank) from hub.application_choices where application_id = p_app), '[]'::jsonb)
  ));
  perform hub.audit('application.submitted', 'application', p_app::text);
end;
$$;

create function hub.withdraw_application(p_app uuid, p_reason text) returns void
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  a hub.applications;
  r record;
begin
  select * into a from hub.applications where id = p_app and applicant_user_id = hub.uid() for update;
  if not found then raise exception 'not_found'; end if;
  if a.status = 'withdrawn' then raise exception 'invalid_state: withdrawn'; end if;

  update hub.applications
     set status = 'withdrawn', withdrawn_at = now(), withdraw_reason = left(p_reason, 1000), updated_at = now()
   where id = p_app;

  for r in
    select i.id, i.slot_id from hub.interviews i
    where i.application_id = p_app and i.status in ('scheduled', 'in_progress')
  loop
    update hub.interviews set status = 'cancelled', cancelled_reason = 'applicant_withdrew', updated_at = now() where id = r.id;
    update hub.interview_slots set status = 'open' where id = r.slot_id and status = 'booked';
    insert into hub.notifications (chapter_id, user_id, kind, title, body, link)
    select a.chapter_id, sm.user_id, 'interview.cancelled', 'An interview was cancelled', 'The applicant withdrew their application.', '/hub/interviews'
    from hub.interview_assignments ia join hub.staff_members sm on sm.id = ia.staff_member_id
    where ia.interview_id = r.id;
  end loop;
  perform hub.audit('application.withdrawn', 'application', p_app::text);
end;
$$;

create function hub.set_stage(p_app uuid, p_stage text, p_reason text default null) returns void
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  a hub.applications;
begin
  select * into a from hub.applications where id = p_app and chapter_id = hub.chapter() for update;
  if not found then raise exception 'not_found'; end if;
  if not (hub.has_any_role(array['president', 'coordinator'])
          or (not hub.is_conflicted(p_app) and hub.lead_department_ids() && hub.application_department_ids(p_app))) then
    raise exception 'not_authorized';
  end if;
  if a.status <> 'submitted' then raise exception 'invalid_state: not_submitted'; end if;
  if p_stage = 'decided' then raise exception 'invalid_state: use_finalize_decision'; end if;
  if a.stage = p_stage then return; end if;

  update hub.applications set stage = p_stage, updated_at = now() where id = p_app;
  insert into hub.stage_transitions (chapter_id, application_id, from_stage, to_stage, actor_user_id, reason)
  values (a.chapter_id, p_app, a.stage, p_stage, hub.uid(), p_reason);
  perform hub.audit('application.stage_changed', 'application', p_app::text,
                    jsonb_build_object('from', a.stage, 'to', p_stage));
  if p_stage = 'interview' then
    perform hub.notify(a.applicant_user_id, 'interview.invited', 'You''re invited to interview',
                       'Choose an interview time that works for you.', '/portal/interview');
  end if;
end;
$$;

-- ───────────── Scheduling ─────────────

create function hub.lead_track(p_app uuid) returns uuid
language sql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
  select c.track_id from hub.application_choices c
  where c.application_id = p_app
  order by c.rank nulls last, c.id
  limit 1
$$;

-- Eligible, available, non-conflicted interviewers for a time window, least-loaded first.
create function hub.pick_panel(p_cycle uuid, p_track uuid, p_starts timestamptz, p_ends timestamptz,
                               p_mode text, p_app uuid, p_need integer)
returns uuid[]
language sql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
  select coalesce(array_agg(x.id), '{}') from (
    select sm.id
    from hub.staff_members sm
    join hub.tracks t on t.id = p_track
    where sm.chapter_id = t.chapter_id and sm.status = 'active'
      and exists (
        select 1 from hub.role_assignments ra
        where ra.staff_member_id = sm.id and ra.revoked_at is null
          and (ra.expires_at is null or ra.expires_at > now())
          and ((ra.role = 'interviewer' and (ra.department_id is null or ra.department_id = t.department_id))
               or (ra.role = 'department_lead' and ra.department_id = t.department_id))
      )
      and exists (
        select 1 from hub.availability av
        where av.staff_member_id = sm.id and av.cycle_id = p_cycle
          and av.starts_at <= p_starts and av.ends_at >= p_ends
          and (av.mode = 'either' or av.mode = p_mode)
      )
      and (p_app is null or not exists (
        select 1 from hub.conflict_declarations cd where cd.staff_member_id = sm.id and cd.application_id = p_app
      ))
      and not exists (
        select 1 from hub.interview_assignments ia join hub.interviews i on i.id = ia.interview_id
        where ia.staff_member_id = sm.id and i.status in ('scheduled', 'in_progress')
          and tstzrange(i.starts_at, i.ends_at) && tstzrange(p_starts, p_ends)
      )
    order by (
      select count(*) from hub.interview_assignments ia join hub.interviews i on i.id = ia.interview_id
      where ia.staff_member_id = sm.id and i.cycle_id = p_cycle and i.status <> 'cancelled'
    ), sm.id
    limit p_need
  ) x
$$;

create function hub.generate_slots(p_track uuid, p_from timestamptz, p_to timestamptz, p_mode text,
                                   p_location uuid default null, p_buffer_minutes integer default 10)
returns integer
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  t hub.tracks;
  c hub.cycles;
  v_start timestamptz;
  v_end timestamptz;
  v_count integer := 0;
begin
  select * into t from hub.tracks where id = p_track and chapter_id = hub.chapter();
  if not found then raise exception 'not_found'; end if;
  if not (hub.has_any_role(array['president', 'coordinator']) or hub.has_role('department_lead', t.department_id)) then
    raise exception 'not_authorized';
  end if;
  if p_mode not in ('online', 'in_person') then raise exception 'validation: mode'; end if;
  if p_mode = 'in_person' and p_location is null then raise exception 'validation: location'; end if;
  if p_to <= p_from or p_to - p_from > interval '31 days' then raise exception 'validation: range'; end if;
  select * into c from hub.cycles where id = t.cycle_id;

  v_start := p_from;
  while v_start + make_interval(mins => c.interview_minutes) <= p_to loop
    v_end := v_start + make_interval(mins => c.interview_minutes);
    if not exists (
         select 1 from hub.interview_slots s
         where s.track_id = p_track and s.status <> 'cancelled'
           and tstzrange(s.starts_at, s.ends_at) && tstzrange(v_start, v_end))
       and coalesce(array_length(hub.pick_panel(t.cycle_id, p_track, v_start, v_end, p_mode, null, c.min_interviewers), 1), 0) >= c.min_interviewers
    then
      insert into hub.interview_slots (chapter_id, cycle_id, track_id, starts_at, ends_at, mode, location_id, created_by)
      values (t.chapter_id, t.cycle_id, p_track, v_start, v_end, p_mode, p_location, hub.uid());
      v_count := v_count + 1;
    end if;
    v_start := v_end + make_interval(mins => p_buffer_minutes);
  end loop;
  perform hub.audit('slots.generated', 'track', p_track::text, jsonb_build_object('count', v_count));
  return v_count;
end;
$$;

create function hub.available_slots(p_app uuid)
returns table (slot_id uuid, starts_at timestamptz, ends_at timestamptz, mode text, location_name text)
language plpgsql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  a hub.applications;
  c hub.cycles;
  v_track uuid;
begin
  select * into a from hub.applications where id = p_app and applicant_user_id = hub.uid();
  if not found then return; end if;
  select * into c from hub.cycles where id = a.cycle_id;
  v_track := hub.lead_track(p_app);
  return query
    select s.id, s.starts_at, s.ends_at, s.mode, l.name
    from hub.interview_slots s left join hub.locations l on l.id = s.location_id
    where s.track_id = v_track and s.status = 'open' and s.starts_at > now() + interval '2 hours'
      and coalesce(array_length(hub.pick_panel(s.cycle_id, s.track_id, s.starts_at, s.ends_at, s.mode, p_app, c.min_interviewers), 1), 0) >= c.min_interviewers
    order by s.starts_at;
end;
$$;

create function hub._book(p_slot uuid, p_app uuid, p_reschedule_count integer) returns uuid
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  a hub.applications;
  s hub.interview_slots;
  c hub.cycles;
  t hub.tracks;
  v_panel uuid[];
  v_interview uuid;
  i integer;
begin
  select * into a from hub.applications where id = p_app for update;
  select * into s from hub.interview_slots where id = p_slot for update;
  if not found then raise exception 'slot_unavailable'; end if;
  if s.status <> 'open' then raise exception 'slot_unavailable'; end if;
  if s.starts_at < now() + interval '2 hours' then raise exception 'slot_too_soon'; end if;
  if s.track_id <> hub.lead_track(p_app) then raise exception 'slot_wrong_track'; end if;
  select * into c from hub.cycles where id = a.cycle_id;
  select * into t from hub.tracks where id = s.track_id;
  v_panel := hub.pick_panel(s.cycle_id, s.track_id, s.starts_at, s.ends_at, s.mode, p_app, c.min_interviewers);
  if coalesce(array_length(v_panel, 1), 0) < c.min_interviewers then
    raise exception 'slot_unavailable';
  end if;

  insert into hub.interviews (chapter_id, cycle_id, application_id, track_id, slot_id, starts_at, ends_at, mode,
                              location_id, kit_id, rubric_id, reschedule_count)
  values (a.chapter_id, a.cycle_id, p_app, s.track_id, s.id, s.starts_at, s.ends_at, s.mode,
          s.location_id, t.kit_id, t.rubric_id, p_reschedule_count)
  returning id into v_interview;

  for i in 1 .. array_length(v_panel, 1) loop
    insert into hub.interview_assignments (chapter_id, interview_id, staff_member_id, role, assigned_by)
    values (a.chapter_id, v_interview, v_panel[i], case when i = 1 then 'lead' else 'panelist' end, null);
  end loop;

  update hub.interview_slots set status = 'booked', hold_user_id = null, hold_expires_at = null where id = s.id;

  insert into hub.notifications (chapter_id, user_id, kind, title, body, link)
  select a.chapter_id, sm.user_id, 'interview.assigned', 'New interview assigned',
         to_char(s.starts_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI') || ' UTC', '/hub/interviews/' || v_interview
  from hub.staff_members sm where sm.id = any (v_panel);

  perform hub.audit('interview.booked', 'interview', v_interview::text, jsonb_build_object('slot', s.id));
  return v_interview;
end;
$$;

create function hub.book_interview(p_slot uuid, p_app uuid) returns uuid
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  a hub.applications;
begin
  select * into a from hub.applications where id = p_app and applicant_user_id = hub.uid() for update;
  if not found then raise exception 'not_found'; end if;
  if a.status <> 'submitted' or a.stage <> 'interview' then raise exception 'invalid_state: not_invited'; end if;
  if exists (select 1 from hub.interviews where application_id = p_app and status in ('scheduled', 'in_progress')) then
    raise exception 'invalid_state: already_booked';
  end if;
  return hub._book(p_slot, p_app, 0);
end;
$$;

create function hub.reschedule_interview(p_interview uuid, p_new_slot uuid) returns uuid
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  iv hub.interviews;
  c hub.cycles;
begin
  select i.* into iv from hub.interviews i join hub.applications a on a.id = i.application_id
  where i.id = p_interview and a.applicant_user_id = hub.uid() for update of i;
  if not found then raise exception 'not_found'; end if;
  if iv.status <> 'scheduled' then raise exception 'invalid_state: not_scheduled'; end if;
  select * into c from hub.cycles where id = iv.cycle_id;
  if iv.reschedule_count >= c.reschedule_limit then raise exception 'reschedule_limit'; end if;
  if now() > iv.starts_at - make_interval(hours => c.reschedule_cutoff_hours) then raise exception 'reschedule_cutoff'; end if;

  update hub.interviews set status = 'cancelled', cancelled_reason = 'rescheduled', updated_at = now() where id = iv.id;
  update hub.interview_slots set status = 'open' where id = iv.slot_id and status = 'booked';
  perform hub.audit('interview.rescheduled', 'interview', iv.id::text);
  return hub._book(p_new_slot, iv.application_id, iv.reschedule_count + 1);
end;
$$;

create function hub.cancel_interview(p_interview uuid, p_reason text) returns void
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  iv hub.interviews;
  c hub.cycles;
  v_applicant uuid;
  v_dept uuid;
begin
  select * into iv from hub.interviews where id = p_interview for update;
  if not found then raise exception 'not_found'; end if;
  select a.applicant_user_id into v_applicant from hub.applications a where a.id = iv.application_id;
  select t.department_id into v_dept from hub.tracks t where t.id = iv.track_id;
  select * into c from hub.cycles where id = iv.cycle_id;
  if v_applicant = hub.uid() then
    if now() > iv.starts_at - make_interval(hours => c.reschedule_cutoff_hours) then raise exception 'reschedule_cutoff'; end if;
  elsif iv.chapter_id = hub.chapter()
        and (hub.has_any_role(array['president', 'coordinator']) or hub.has_role('department_lead', v_dept)) then
    null;
  else
    raise exception 'not_authorized';
  end if;
  if iv.status not in ('scheduled', 'in_progress') then raise exception 'invalid_state: not_active'; end if;

  update hub.interviews set status = 'cancelled', cancelled_reason = left(coalesce(p_reason, ''), 500), updated_at = now() where id = iv.id;
  update hub.interview_slots set status = 'open' where id = iv.slot_id and status = 'booked';
  insert into hub.notifications (chapter_id, user_id, kind, title, body, link)
  select iv.chapter_id, sm.user_id, 'interview.cancelled', 'An interview was cancelled', coalesce(p_reason, ''), '/hub/interviews'
  from hub.interview_assignments ia join hub.staff_members sm on sm.id = ia.staff_member_id
  where ia.interview_id = iv.id;
  if v_applicant <> hub.uid() then
    insert into hub.notifications (chapter_id, user_id, kind, title, body, link)
    values (iv.chapter_id, v_applicant, 'interview.cancelled', 'Your interview was cancelled',
            'Please choose a new time or contact the recruitment team.', '/portal/interview');
  end if;
  perform hub.audit('interview.cancelled', 'interview', iv.id::text);
end;
$$;

create function hub.set_meeting_link(p_interview uuid, p_url_enc text) returns void
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  iv hub.interviews;
begin
  select * into iv from hub.interviews where id = p_interview and chapter_id = hub.chapter();
  if not found then raise exception 'not_found'; end if;
  if not (hub.is_assigned(p_interview) or hub.has_any_role(array['president', 'coordinator'])) then
    raise exception 'not_authorized';
  end if;
  if iv.mode <> 'online' then raise exception 'invalid_state: not_online'; end if;
  update hub.interviews set meeting_url_enc = p_url_enc, updated_at = now() where id = p_interview;
  perform hub.audit('interview.meeting_link_set', 'interview', p_interview::text);
end;
$$;

-- ───────────── Interview room (waiting room and two-interviewer rule) ─────────────

create function hub.present_interviewers(p_interview uuid) returns integer
language sql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
  select count(*)::integer from hub.room_presence rp
  join hub.staff_members sm on sm.user_id = rp.user_id
  join hub.interview_assignments ia on ia.staff_member_id = sm.id and ia.interview_id = rp.interview_id
  where rp.interview_id = p_interview and rp.role = 'interviewer' and rp.status = 'present'
    and rp.last_seen_at > now() - interval '45 seconds'
$$;

create function hub.enter_room(p_interview uuid) returns text
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  iv hub.interviews;
  v_applicant uuid;
  v_age text;
  v_existing hub.room_presence;
begin
  select * into iv from hub.interviews where id = p_interview;
  if not found or iv.status not in ('scheduled', 'in_progress') then raise exception 'not_found'; end if;
  if now() < iv.starts_at - interval '15 minutes' or now() > iv.ends_at + interval '30 minutes' then
    raise exception 'room_closed';
  end if;
  select a.applicant_user_id into v_applicant from hub.applications a where a.id = iv.application_id;

  if hub.uid() = v_applicant then
    select age_group into v_age from hub.applicant_profiles where user_id = v_applicant;
    if v_age = '13_17' and not exists (
      select 1 from hub.guardian_acknowledgments g where g.applicant_user_id = v_applicant and g.acknowledged_at is not null
    ) then
      raise exception 'guardian_ack_required';
    end if;
    select * into v_existing from hub.room_presence where interview_id = p_interview and user_id = v_applicant;
    if found and v_existing.status = 'denied' then
      raise exception 'admission_denied';
    end if;
    insert into hub.room_presence as rp (chapter_id, interview_id, user_id, role, status, last_seen_at)
    values (iv.chapter_id, p_interview, v_applicant, 'applicant', 'waiting', now())
    on conflict (interview_id, user_id) do update
      set status = case when rp.admitted_at is not null then 'admitted' else 'waiting' end,
          last_seen_at = now();
    return (select status from hub.room_presence where interview_id = p_interview and user_id = v_applicant);
  end if;

  if iv.chapter_id = hub.chapter() and hub.is_assigned(p_interview) then
    insert into hub.room_presence (chapter_id, interview_id, user_id, role, status, last_seen_at)
    values (iv.chapter_id, p_interview, hub.uid(), 'interviewer', 'present', now())
    on conflict (interview_id, user_id) do update set status = 'present', last_seen_at = now();
    insert into hub.attendance_events (chapter_id, interview_id, user_id, subject, event, recorded_by)
    values (iv.chapter_id, p_interview, hub.uid(), 'interviewer', 'joined', hub.uid());
    if iv.status = 'scheduled' then
      update hub.interviews set status = 'in_progress', updated_at = now() where id = p_interview;
    end if;
    return 'present';
  end if;
  raise exception 'not_authorized';
end;
$$;

create function hub.room_heartbeat(p_interview uuid) returns void
language sql security definer set search_path = pg_catalog, hub, pg_temp
as $$
  update hub.room_presence set last_seen_at = now()
  where interview_id = p_interview and user_id = hub.uid() and status in ('present', 'waiting', 'admitted')
$$;

create function hub.leave_room(p_interview uuid) returns void
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  v_role text;
begin
  update hub.room_presence set status = 'left', last_seen_at = now()
  where interview_id = p_interview and user_id = hub.uid() and status in ('present', 'waiting', 'admitted')
  returning role into v_role;
  if v_role is not null then
    insert into hub.attendance_events (chapter_id, interview_id, user_id, subject, event, recorded_by)
    select i.chapter_id, p_interview, hub.uid(), v_role, 'left', hub.uid() from hub.interviews i where i.id = p_interview;
  end if;
end;
$$;

create function hub.room_state(p_interview uuid)
returns table (present_interviewers integer, required_interviewers integer, applicant_status text, applicant_last_seen timestamptz)
language plpgsql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  iv hub.interviews;
  v_applicant uuid;
begin
  select * into iv from hub.interviews where id = p_interview;
  if not found then return; end if;
  select a.applicant_user_id into v_applicant from hub.applications a where a.id = iv.application_id;
  if not (hub.uid() = v_applicant or (iv.chapter_id = hub.chapter() and (hub.is_assigned(p_interview)
          or hub.has_any_role(array['president', 'coordinator', 'super_admin'])))) then
    return;
  end if;
  return query
    select hub.present_interviewers(p_interview),
           (select c.min_interviewers from hub.cycles c where c.id = iv.cycle_id),
           (select rp.status from hub.room_presence rp where rp.interview_id = p_interview and rp.user_id = v_applicant),
           (select rp.last_seen_at from hub.room_presence rp where rp.interview_id = p_interview and rp.user_id = v_applicant);
end;
$$;

create function hub._admit(p_interview uuid) returns void
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  iv hub.interviews;
  v_applicant uuid;
begin
  select * into iv from hub.interviews where id = p_interview;
  select a.applicant_user_id into v_applicant from hub.applications a where a.id = iv.application_id;
  update hub.room_presence set status = 'admitted', admitted_by = hub.uid(), admitted_at = now()
  where interview_id = p_interview and user_id = v_applicant and status in ('waiting', 'left');
  if not found then raise exception 'applicant_not_waiting'; end if;
  insert into hub.attendance_events (chapter_id, interview_id, user_id, subject, event, recorded_by)
  values (iv.chapter_id, p_interview, v_applicant, 'applicant', 'admitted', hub.uid());
end;
$$;

create function hub.admit_applicant(p_interview uuid) returns void
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  iv hub.interviews;
  v_required integer;
  v_present integer;
begin
  select * into iv from hub.interviews where id = p_interview and chapter_id = hub.chapter();
  if not found then raise exception 'not_found'; end if;
  if not hub.is_assigned(p_interview) then raise exception 'not_authorized'; end if;
  select c.min_interviewers into v_required from hub.cycles c where c.id = iv.cycle_id;
  v_present := hub.present_interviewers(p_interview);
  if v_present < v_required then
    raise exception 'two_interviewer_rule: % of % present', v_present, v_required;
  end if;
  perform hub._admit(p_interview);
  perform hub.audit('room.admitted', 'interview', p_interview::text, jsonb_build_object('present', v_present));
end;
$$;

create function hub.override_admission(p_interview uuid, p_reason text) returns void
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  iv hub.interviews;
  v_present integer;
begin
  select * into iv from hub.interviews where id = p_interview and chapter_id = hub.chapter();
  if not found then raise exception 'not_found'; end if;
  if not hub.has_any_role(array['super_admin', 'president', 'coordinator']) then raise exception 'not_authorized'; end if;
  if p_reason is null or length(trim(p_reason)) < 15 then raise exception 'validation: reason'; end if;
  v_present := hub.present_interviewers(p_interview);
  insert into hub.admission_overrides (chapter_id, interview_id, actor_user_id, reason, present_interviewers)
  values (iv.chapter_id, p_interview, hub.uid(), trim(p_reason), v_present);
  perform hub._admit(p_interview);
  perform hub.audit('room.admission_override', 'interview', p_interview::text,
                    jsonb_build_object('present', v_present, 'reason', trim(p_reason)));
  perform hub.notify_role('president', 'room.override', 'Two-interviewer rule overridden',
                          'An administrator admitted an applicant with ' || v_present || ' interviewer(s) present. Reason: ' || trim(p_reason),
                          '/hub/organization/activity');
end;
$$;

create function hub.deny_applicant(p_interview uuid) returns void
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  v_applicant uuid;
begin
  if not hub.is_assigned(p_interview) then raise exception 'not_authorized'; end if;
  select a.applicant_user_id into v_applicant
  from hub.interviews i join hub.applications a on a.id = i.application_id where i.id = p_interview;
  update hub.room_presence set status = 'denied' where interview_id = p_interview and user_id = v_applicant;
  perform hub.audit('room.denied', 'interview', p_interview::text);
end;
$$;

create function hub.applicant_meeting_link(p_interview uuid) returns text
language sql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
  select i.meeting_url_enc
  from hub.interviews i join hub.applications a on a.id = i.application_id
  join hub.room_presence rp on rp.interview_id = i.id and rp.user_id = a.applicant_user_id
  where i.id = p_interview and a.applicant_user_id = hub.uid() and rp.status = 'admitted'
$$;

create function hub.applicant_panel(p_interview uuid) returns table (display_name text, role text)
language sql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
  select split_part(sm.display_name, ' ', 1) || coalesce(' ' || left(nullif(split_part(sm.display_name, ' ', 2), ''), 1) || '.', ''),
         ia.role
  from hub.interviews i join hub.applications a on a.id = i.application_id
  join hub.interview_assignments ia on ia.interview_id = i.id
  join hub.staff_members sm on sm.id = ia.staff_member_id
  where i.id = p_interview and a.applicant_user_id = hub.uid()
  order by ia.role, sm.display_name
$$;

create function hub.record_attendance(p_interview uuid, p_subject text, p_event text) returns void
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  iv hub.interviews;
  v_applicant uuid;
begin
  select * into iv from hub.interviews where id = p_interview and chapter_id = hub.chapter();
  if not found then raise exception 'not_found'; end if;
  if not (hub.is_assigned(p_interview) or hub.has_any_role(array['president', 'coordinator'])) then
    raise exception 'not_authorized';
  end if;
  if p_subject not in ('applicant', 'interviewer') or p_event not in ('checked_in', 'no_show') then
    raise exception 'validation: event';
  end if;
  select a.applicant_user_id into v_applicant from hub.applications a where a.id = iv.application_id;
  insert into hub.attendance_events (chapter_id, interview_id, user_id, subject, event, source, recorded_by)
  values (iv.chapter_id, p_interview, case when p_subject = 'applicant' then v_applicant else hub.uid() end,
          p_subject, p_event, 'manual', hub.uid());
  if p_subject = 'applicant' and p_event = 'no_show' then
    update hub.interviews set status = 'no_show', updated_at = now() where id = p_interview;
  end if;
  perform hub.audit('attendance.recorded', 'interview', p_interview::text, jsonb_build_object('subject', p_subject, 'event', p_event));
end;
$$;

create function hub.complete_interview(p_interview uuid) returns void
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
begin
  if not hub.is_assigned(p_interview) then raise exception 'not_authorized'; end if;
  update hub.interviews set status = 'completed', updated_at = now()
  where id = p_interview and status in ('scheduled', 'in_progress');
  update hub.room_presence set status = 'left' where interview_id = p_interview and status in ('present', 'waiting', 'admitted');
  perform hub.audit('interview.completed', 'interview', p_interview::text);
end;
$$;

-- ───────────── Scorecards ─────────────

create function hub.start_scorecard(p_interview uuid) returns uuid
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  iv hub.interviews;
  v_staff uuid := hub.my_staff_id();
  v_id uuid;
begin
  select * into iv from hub.interviews where id = p_interview and chapter_id = hub.chapter();
  if not found then raise exception 'not_found'; end if;
  if not hub.is_assigned(p_interview) then raise exception 'not_authorized'; end if;
  if iv.rubric_id is null then raise exception 'invalid_state: no_rubric'; end if;
  select id into v_id from hub.scorecards where interview_id = p_interview and staff_member_id = v_staff;
  if v_id is not null then return v_id; end if;
  insert into hub.scorecards (chapter_id, interview_id, staff_member_id, rubric_id)
  values (iv.chapter_id, p_interview, v_staff, iv.rubric_id) returning id into v_id;
  insert into hub.criterion_scores (chapter_id, scorecard_id, criterion_id)
  select iv.chapter_id, v_id, rc.id from hub.rubric_criteria rc where rc.rubric_id = iv.rubric_id;
  return v_id;
end;
$$;

create function hub.submit_scorecard(p_scorecard uuid) returns void
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  s hub.scorecards;
  v_incomplete integer;
begin
  select * into s from hub.scorecards where id = p_scorecard and staff_member_id = hub.my_staff_id() for update;
  if not found then raise exception 'not_found'; end if;
  if s.status = 'submitted' then raise exception 'invalid_state: submitted'; end if;
  if s.recommendation is null then raise exception 'validation: recommendation'; end if;
  select count(*) into v_incomplete from hub.criterion_scores cs
  where cs.scorecard_id = p_scorecard and (cs.score is null or length(trim(cs.evidence)) < 20);
  if v_incomplete > 0 then raise exception 'validation: % criteria need a score and evidence', v_incomplete; end if;
  perform set_config('hub.allow_scorecard_write', 'on', true);
  update hub.scorecards set status = 'submitted', submitted_at = now(), updated_at = now() where id = p_scorecard;
  perform set_config('hub.allow_scorecard_write', 'off', true);
  perform hub.audit('scorecard.submitted', 'scorecard', p_scorecard::text);
end;
$$;

-- p_changes: {"recommendation": "...", "summary": "...", "scores": [{"criterion_id": "...", "score": 3, "evidence": "..."}]}
create function hub.amend_scorecard(p_scorecard uuid, p_changes jsonb, p_reason text) returns void
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  s hub.scorecards;
  v_before jsonb;
  v_after jsonb;
  item jsonb;
begin
  select * into s from hub.scorecards where id = p_scorecard and staff_member_id = hub.my_staff_id() for update;
  if not found then raise exception 'not_found'; end if;
  if s.status <> 'submitted' then raise exception 'invalid_state: not_submitted'; end if;
  if p_reason is null or length(trim(p_reason)) < 10 then raise exception 'validation: reason'; end if;

  select jsonb_build_object('recommendation', s.recommendation, 'summary', s.summary,
    'scores', (select jsonb_agg(jsonb_build_object('criterion_id', criterion_id, 'score', score, 'evidence', evidence) order by criterion_id)
               from hub.criterion_scores where scorecard_id = p_scorecard))
  into v_before;

  perform set_config('hub.allow_scorecard_write', 'on', true);
  if p_changes ? 'recommendation' then
    update hub.scorecards set recommendation = p_changes ->> 'recommendation' where id = p_scorecard;
  end if;
  if p_changes ? 'summary' then
    update hub.scorecards set summary = p_changes ->> 'summary' where id = p_scorecard;
  end if;
  for item in select * from jsonb_array_elements(coalesce(p_changes -> 'scores', '[]'::jsonb)) loop
    if length(trim(coalesce(item ->> 'evidence', ''))) < 20 then
      raise exception 'validation: evidence';
    end if;
    update hub.criterion_scores
       set score = (item ->> 'score')::integer, evidence = item ->> 'evidence'
     where scorecard_id = p_scorecard and criterion_id = (item ->> 'criterion_id')::uuid;
  end loop;
  update hub.scorecards set updated_at = now() where id = p_scorecard;
  perform set_config('hub.allow_scorecard_write', 'off', true);

  select jsonb_build_object('recommendation', s2.recommendation, 'summary', s2.summary,
    'scores', (select jsonb_agg(jsonb_build_object('criterion_id', criterion_id, 'score', score, 'evidence', evidence) order by criterion_id)
               from hub.criterion_scores where scorecard_id = p_scorecard))
  into v_after from hub.scorecards s2 where s2.id = p_scorecard;

  insert into hub.scorecard_amendments (chapter_id, scorecard_id, actor_user_id, reason, before, after)
  values (s.chapter_id, p_scorecard, hub.uid(), trim(p_reason), v_before, v_after);
  perform hub.audit('scorecard.amended', 'scorecard', p_scorecard::text);
end;
$$;

-- ───────────── Decisions ─────────────

create function hub.finalize_decision(p_app uuid, p_outcome text, p_track uuid, p_rationale text, p_waitlist_rank integer default null)
returns uuid
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  a hub.applications;
  v_id uuid;
begin
  if not hub.has_role('president') then raise exception 'not_authorized'; end if;
  select * into a from hub.applications where id = p_app and chapter_id = hub.chapter() for update;
  if not found then raise exception 'not_found'; end if;
  if a.status <> 'submitted' then raise exception 'invalid_state: not_submitted'; end if;
  if exists (select 1 from hub.decisions where application_id = p_app) then
    raise exception 'invalid_state: already_final';
  end if;
  if p_rationale is null or length(trim(p_rationale)) < 20 then raise exception 'validation: rationale'; end if;
  if p_track is not null and not exists (select 1 from hub.application_choices where application_id = p_app and track_id = p_track) then
    raise exception 'validation: track';
  end if;

  insert into hub.decisions (chapter_id, cycle_id, application_id, track_id, outcome, waitlist_rank, finalized_by_staff_id)
  values (a.chapter_id, a.cycle_id, p_app, p_track, p_outcome, p_waitlist_rank, hub.my_staff_id())
  returning id into v_id;
  insert into hub.decision_rationales (decision_id, chapter_id, rationale) values (v_id, a.chapter_id, trim(p_rationale));
  update hub.applications set stage = 'decided', updated_at = now() where id = p_app;
  insert into hub.stage_transitions (chapter_id, application_id, from_stage, to_stage, actor_user_id, reason)
  values (a.chapter_id, p_app, a.stage, 'decided', hub.uid(), 'decision finalized');
  perform hub.audit('decision.finalized', 'decision', v_id::text, jsonb_build_object('outcome', p_outcome));
  return v_id;
end;
$$;

create function hub.change_decision(p_decision uuid, p_outcome text, p_track uuid, p_rationale text, p_reason text,
                                    p_waitlist_rank integer default null)
returns void
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  d hub.decisions;
  v_before jsonb;
  v_applicant uuid;
begin
  if not hub.has_role('president') then raise exception 'not_authorized'; end if;
  select * into d from hub.decisions where id = p_decision and chapter_id = hub.chapter() for update;
  if not found then raise exception 'not_found'; end if;
  if p_reason is null or length(trim(p_reason)) < 15 then raise exception 'validation: reason'; end if;
  if p_rationale is null or length(trim(p_rationale)) < 20 then raise exception 'validation: rationale'; end if;

  select jsonb_build_object('outcome', d.outcome, 'track_id', d.track_id, 'waitlist_rank', d.waitlist_rank, 'version', d.version,
                            'rationale', (select rationale from hub.decision_rationales where decision_id = d.id))
  into v_before;

  perform set_config('hub.allow_decision_write', 'on', true);
  update hub.decisions
     set outcome = p_outcome, track_id = p_track, waitlist_rank = p_waitlist_rank,
         version = version + 1, updated_at = now(), finalized_by_staff_id = hub.my_staff_id()
   where id = p_decision;
  update hub.decision_rationales set rationale = trim(p_rationale), updated_at = now() where decision_id = p_decision;
  perform set_config('hub.allow_decision_write', 'off', true);

  insert into hub.decision_changes (chapter_id, decision_id, before, after, reason, actor_user_id)
  values (d.chapter_id, p_decision, v_before,
          jsonb_build_object('outcome', p_outcome, 'track_id', p_track, 'waitlist_rank', p_waitlist_rank,
                             'version', d.version + 1, 'rationale', trim(p_rationale)),
          trim(p_reason), hub.uid());

  if d.released_at is not null then
    select a.applicant_user_id into v_applicant from hub.applications a where a.id = d.application_id;
    perform hub.notify(v_applicant, 'decision.updated', 'Your application decision was updated',
                       'Please review the updated decision in your portal.', '/portal/decision');
    if p_outcome = 'accept' and not exists (select 1 from hub.offers where decision_id = p_decision) then
      insert into hub.offers (chapter_id, decision_id, respond_by)
      select d.chapter_id, p_decision, now() + make_interval(days => c.offer_response_days)
      from hub.cycles c where c.id = d.cycle_id;
    end if;
  end if;
  perform hub.audit('decision.changed', 'decision', p_decision::text, jsonb_build_object('reason', trim(p_reason)));
end;
$$;

create function hub.schedule_release(p_cycle uuid, p_at timestamptz) returns uuid
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  v_batch uuid;
  v_count integer;
begin
  if not hub.has_role('president') then raise exception 'not_authorized'; end if;
  if not exists (select 1 from hub.cycles where id = p_cycle and chapter_id = hub.chapter()) then raise exception 'not_found'; end if;
  insert into hub.release_batches (chapter_id, cycle_id, scheduled_for, approved_by)
  values (hub.chapter(), p_cycle, p_at, hub.uid()) returning id into v_batch;
  update hub.decisions set release_batch_id = v_batch
  where cycle_id = p_cycle and released_at is null and chapter_id = hub.chapter();
  get diagnostics v_count = row_count;
  if v_count = 0 then raise exception 'invalid_state: nothing_to_release'; end if;
  perform hub.audit('release.scheduled', 'release_batch', v_batch::text, jsonb_build_object('decisions', v_count, 'at', p_at));
  return v_batch;
end;
$$;

-- Runs from the job runner (and from "Release now" for the President). Idempotent.
create function hub.release_due_batches(p_force_batch uuid default null) returns integer
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  b hub.release_batches;
  v_total integer := 0;
begin
  if p_force_batch is not null and not hub.has_role('president') then raise exception 'not_authorized'; end if;
  if p_force_batch is null and hub.actor_kind() <> 'system' then raise exception 'not_authorized'; end if;
  for b in
    select * from hub.release_batches
    where chapter_id = hub.chapter() and status = 'scheduled'
      and (id = p_force_batch or (p_force_batch is null and scheduled_for <= now()))
    for update skip locked
  loop
    perform set_config('hub.allow_decision_write', 'on', true);
    update hub.decisions set released_at = now() where release_batch_id = b.id and released_at is null;
    perform set_config('hub.allow_decision_write', 'off', true);
    insert into hub.offers (chapter_id, decision_id, respond_by)
    select d.chapter_id, d.id, now() + make_interval(days => c.offer_response_days)
    from hub.decisions d join hub.cycles c on c.id = d.cycle_id
    where d.release_batch_id = b.id and d.outcome = 'accept'
    on conflict (decision_id) do nothing;
    insert into hub.notifications (chapter_id, user_id, kind, title, body, link)
    select d.chapter_id, a.applicant_user_id, 'decision.released', 'Your application decision is ready',
           'Sign in to see your decision.', '/portal/decision'
    from hub.decisions d join hub.applications a on a.id = d.application_id
    where d.release_batch_id = b.id;
    update hub.release_batches set status = 'released', released_at = now() where id = b.id;
    v_total := v_total + 1;
    perform hub.audit('release.released', 'release_batch', b.id::text);
  end loop;
  return v_total;
end;
$$;

create function hub.respond_offer(p_offer uuid, p_response text) returns void
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  o hub.offers;
begin
  if p_response not in ('accepted', 'declined') then raise exception 'validation: response'; end if;
  select o2.* into o from hub.offers o2
  join hub.decisions d on d.id = o2.decision_id
  join hub.applications a on a.id = d.application_id
  where o2.id = p_offer and a.applicant_user_id = hub.uid() and d.released_at is not null
  for update of o2;
  if not found then raise exception 'not_found'; end if;
  if o.response <> 'pending' then raise exception 'invalid_state: responded'; end if;
  if now() > o.respond_by then raise exception 'invalid_state: expired'; end if;
  update hub.offers set response = p_response, responded_at = now() where id = p_offer;
  perform hub.audit('offer.' || p_response, 'offer', p_offer::text);
  perform hub.notify_role('coordinator', 'offer.response', 'An applicant responded to an offer', 'Response: ' || p_response, '/hub/decisions');
end;
$$;

-- ───────────── Access grants ─────────────

create function hub.grant_access(p_staff uuid, p_scope text, p_cycle uuid, p_reason text, p_hours integer)
returns uuid
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  v_id uuid;
begin
  if p_reason is null or length(trim(p_reason)) < 10 then raise exception 'validation: reason'; end if;
  if p_hours < 1 or p_hours > 24 * 120 then raise exception 'validation: duration'; end if;
  if p_scope = 'evaluations' then
    if not hub.has_role('president') then raise exception 'not_authorized'; end if;
    if p_cycle is null then raise exception 'validation: cycle'; end if;
  elsif p_scope = 'break_glass' then
    if not hub.has_role('super_admin') or p_staff <> hub.my_staff_id() then raise exception 'not_authorized'; end if;
    if p_hours > 2 then raise exception 'validation: duration'; end if;
  else
    raise exception 'validation: scope';
  end if;
  insert into hub.access_grants (chapter_id, staff_member_id, scope, cycle_id, reason, granted_by, expires_at)
  values (hub.chapter(), p_staff, p_scope, p_cycle, trim(p_reason), hub.uid(), now() + make_interval(hours => p_hours))
  returning id into v_id;
  perform hub.audit('access.granted', 'access_grant', v_id::text,
                    jsonb_build_object('scope', p_scope, 'staff', p_staff, 'cycle', p_cycle, 'hours', p_hours, 'reason', trim(p_reason)));
  if p_scope = 'break_glass' then
    perform hub.notify_role('president', 'access.break_glass', 'Emergency access used',
                            'A Super Admin opened emergency access. Reason: ' || trim(p_reason), '/hub/organization/activity');
  end if;
  return v_id;
end;
$$;

create function hub.revoke_access(p_grant uuid) returns void
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
begin
  if not hub.has_any_role(array['president', 'super_admin']) then raise exception 'not_authorized'; end if;
  update hub.access_grants set revoked_at = now() where id = p_grant and chapter_id = hub.chapter() and revoked_at is null;
  if not found then raise exception 'not_found'; end if;
  perform hub.audit('access.revoked', 'access_grant', p_grant::text);
end;
$$;

-- ───────────── Guardians ─────────────

create function hub.create_guardian_request(p_token_hash text, p_notice_version text, p_email_hash text, p_days integer default 7)
returns void
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  v_open integer;
begin
  if not exists (select 1 from hub.guardian_contacts where applicant_user_id = hub.uid() and email_hash = p_email_hash) then
    raise exception 'validation: guardian';
  end if;
  if exists (select 1 from hub.guardian_acknowledgments where applicant_user_id = hub.uid() and acknowledged_at is not null) then
    raise exception 'invalid_state: acknowledged';
  end if;
  select count(*) into v_open from hub.guardian_acknowledgments where applicant_user_id = hub.uid();
  if v_open >= 4 then raise exception 'rate_limited'; end if;
  insert into hub.guardian_acknowledgments (applicant_user_id, token_hash, notice_version, expires_at)
  values (hub.uid(), p_token_hash, p_notice_version, now() + make_interval(days => p_days));
  perform hub.audit('guardian.requested', 'applicant', hub.uid()::text);
end;
$$;

-- Called from the public guardian page. The token is the only credential, so it is single-use and expires.
create function hub.acknowledge_guardian(p_token_hash text, p_name text) returns boolean
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  g hub.guardian_acknowledgments;
  v_chapter uuid;
begin
  if p_name is null or length(trim(p_name)) < 2 then raise exception 'validation: name'; end if;
  select * into g from hub.guardian_acknowledgments where token_hash = p_token_hash for update;
  if not found or g.acknowledged_at is not null or g.expires_at < now() then
    return false;
  end if;
  update hub.guardian_acknowledgments set acknowledged_at = now(), acknowledged_name = left(trim(p_name), 200) where id = g.id;
  select a.chapter_id into v_chapter from hub.applications a where a.applicant_user_id = g.applicant_user_id order by a.created_at desc limit 1;
  insert into hub.consent_records (chapter_id, user_id, kind, notice_version, meta)
  values (coalesce(v_chapter, (select id from hub.chapters order by created_at limit 1)), g.applicant_user_id, 'guardian_ack', g.notice_version,
          jsonb_build_object('acknowledged_name', left(trim(p_name), 200), 'verification', 'none — name typed by the person who opened the emailed link'));
  insert into hub.audit_events (chapter_id, actor_user_id, actor_kind, action, target_type, target_id)
  values (v_chapter, null, 'guardian_link', 'guardian.acknowledged', 'applicant', g.applicant_user_id::text);
  return true;
end;
$$;

create function hub.guardian_token_info(p_token_hash text)
returns table (applicant_first_name text, expires_at timestamptz, acknowledged boolean, notice_version text)
language sql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
  select p.first_name, g.expires_at, g.acknowledged_at is not null, g.notice_version
  from hub.guardian_acknowledgments g join hub.applicant_profiles p on p.user_id = g.applicant_user_id
  where g.token_hash = p_token_hash
$$;

create function hub.guardian_status(p_user uuid) returns text
language sql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
  select case
    when (select age_group from hub.applicant_profiles where user_id = p_user) <> '13_17' then 'not_required'
    when exists (select 1 from hub.guardian_acknowledgments where applicant_user_id = p_user and acknowledged_at is not null) then 'acknowledged'
    when exists (select 1 from hub.guardian_acknowledgments where applicant_user_id = p_user) then 'pending'
    else 'not_requested'
  end
  where p_user = hub.uid() or hub.can_see_application(
    (select a.id from hub.applications a where a.applicant_user_id = p_user and a.chapter_id = hub.chapter() order by a.created_at desc limit 1))
$$;

-- ───────────── Deletion requests ─────────────

create function hub.request_deletion(p_note text) returns uuid
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  v_id uuid;
begin
  if hub.uid() is null then raise exception 'not_authorized'; end if;
  select id into v_id from hub.deletion_requests where subject_user_id = hub.uid() and status = 'received';
  if v_id is not null then return v_id; end if;
  insert into hub.deletion_requests (chapter_id, subject_user_id, requested_via, requester_note)
  values (hub.chapter(), hub.uid(), 'applicant', left(p_note, 1000)) returning id into v_id;
  perform hub.audit('deletion.requested', 'deletion_request', v_id::text);
  perform hub.notify_role('coordinator', 'deletion.requested', 'New data deletion request', 'Due within 30 days.', '/hub/organization/deletions');
  return v_id;
end;
$$;

-- Deletes everything the Hub holds about one applicant, pseudonymizes the activity log and records a
-- tombstone so that a restored backup can be re-scrubbed. p_subject_hash is computed by the server
-- as HMAC-SHA256(TOMBSTONE_PEPPER, user_id).
create function hub.execute_deletion(p_request uuid, p_subject_hash text) returns void
language plpgsql security definer set search_path = pg_catalog, hub, hub_auth, pg_temp
as $$
declare
  r hub.deletion_requests;
  v_subject uuid;
begin
  if not hub.has_any_role(array['super_admin', 'president']) then raise exception 'not_authorized'; end if;
  select * into r from hub.deletion_requests where id = p_request and chapter_id = hub.chapter() for update;
  if not found then raise exception 'not_found'; end if;
  if r.status <> 'received' then raise exception 'invalid_state: processed'; end if;
  v_subject := r.subject_user_id;
  if v_subject is null then raise exception 'validation: subject'; end if;
  if exists (select 1 from hub.staff_members where user_id = v_subject) then
    raise exception 'invalid_state: subject_is_staff';
  end if;

  delete from hub.applications where applicant_user_id = v_subject;           -- cascades to answers, interviews, scorecards, decisions…
  delete from hub.applicant_profiles where user_id = v_subject;               -- cascades to guardian data
  delete from hub.notifications where user_id = v_subject;
  delete from hub.outbound_emails where to_user_id = v_subject;
  delete from hub.consent_records where user_id = v_subject;
  delete from hub.device_checks where user_id = v_subject;
  delete from hub.room_presence where user_id = v_subject;
  update hub.attendance_events set user_id = null where user_id = v_subject;

  perform set_config('hub.allow_audit_redaction', 'on', true);
  update hub.audit_events
     set actor_user_id = case when actor_user_id = v_subject then null else actor_user_id end,
         target_id = case when target_id = v_subject::text then 'redacted:' || left(p_subject_hash, 12) else target_id end,
         metadata = metadata - 'email' - 'name'
   where actor_user_id = v_subject or target_id = v_subject::text;
  perform set_config('hub.allow_audit_redaction', 'off', true);

  delete from hub_auth.users where id = v_subject;                           -- cascades to sessions and factors
  insert into hub.deletion_tombstones (subject_hash) values (p_subject_hash) on conflict do nothing;
  update hub.deletion_requests
     set status = 'completed', completed_at = now(), processed_by = hub.uid(), subject_user_id = null,
         outcome_note = 'Deleted. Tombstone ' || left(p_subject_hash, 12)
   where id = p_request;
  perform hub.audit('deletion.completed', 'deletion_request', p_request::text, jsonb_build_object('tombstone', left(p_subject_hash, 12)));
end;
$$;

-- ───────────── Retention (report-only) ─────────────

create function hub.retention_report() returns jsonb
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  p record;
  v_findings jsonb := '[]'::jsonb;
  v_count bigint;
begin
  if not (hub.actor_kind() = 'system' or hub.has_any_role(array['super_admin', 'president'])) then
    raise exception 'not_authorized';
  end if;
  for p in select * from hub.retention_policies where chapter_id = hub.chapter() order by data_class loop
    v_count := case p.data_class
      when 'unsubmitted_drafts' then (select count(*) from hub.applications where chapter_id = hub.chapter() and status = 'draft'
                                       and updated_at < now() - make_interval(days => p.keep_days))
      when 'private_notes' then (select count(*) from hub.interview_notes n join hub.interviews i on i.id = n.interview_id
                                 join hub.decisions d on d.application_id = i.application_id
                                 where n.chapter_id = hub.chapter() and n.visibility = 'private' and d.released_at < now() - make_interval(days => p.keep_days))
      when 'declined_evaluations' then (select count(*) from hub.decisions d where d.chapter_id = hub.chapter() and d.outcome = 'decline'
                                        and d.released_at < now() - make_interval(days => p.keep_days))
      when 'operational_logs' then (select count(*) from hub.attendance_events where chapter_id = hub.chapter() and created_at < now() - make_interval(days => p.keep_days))
                                 + (select count(*) from hub.outbound_emails where chapter_id = hub.chapter() and created_at < now() - make_interval(days => p.keep_days))
      when 'audit_log' then (select count(*) from hub.audit_events where chapter_id = hub.chapter() and created_at < now() - make_interval(days => p.keep_days))
      else 0 end;
    v_findings := v_findings || jsonb_build_object('data_class', p.data_class, 'keep_days', p.keep_days, 'mode', p.mode,
                                                   'would_delete', v_count, 'deleted', 0);
  end loop;
  insert into hub.retention_reports (chapter_id, findings) values (hub.chapter(), v_findings);
  return v_findings;
end;
$$;

-- ───────────── Usage report ─────────────

create function hub.usage_snapshot() returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, hub, hub_auth, pg_temp
as $$
begin
  if not hub.has_any_role(array['super_admin', 'president', 'coordinator']) then raise exception 'not_authorized'; end if;
  return jsonb_build_object(
    'database_bytes', pg_database_size(current_database()),
    'emails_today', (select count(*) from hub.outbound_emails where status in ('sent', 'sending') and sent_at >= date_trunc('day', now())),
    'emails_month', (select count(*) from hub.outbound_emails where status in ('sent', 'sending') and sent_at >= date_trunc('month', now())),
    'emails_queued', (select count(*) from hub.outbound_emails where status in ('queued', 'deferred')),
    'emails_manual', (select count(*) from hub.outbound_emails where status = 'manual'),
    'emails_failed', (select count(*) from hub.outbound_emails where status = 'failed'),
    'video_minutes_month', coalesce((select sum(participant_minutes) from hub.video_usage_ledger
                                     where period = to_char(now(), 'YYYY-MM') and kind in ('actual', 'reservation', 'release', 'adjustment')), 0),
    'jobs_pending', (select count(*) from hub.jobs where status = 'pending'),
    'jobs_failed', (select count(*) from hub.jobs where status = 'failed'),
    'last_backup', (select max(created_at) from hub.backup_runs where kind = 'backup' and status = 'succeeded'),
    'last_restore_drill', (select max(created_at) from hub.backup_runs where kind = 'restore_drill' and status = 'succeeded'),
    'active_sessions', (select count(*) from hub_auth.sessions where revoked_at is null and expires_at > now())
  );
end;
$$;

reset role;
revoke create on schema hub from hub_definer;
