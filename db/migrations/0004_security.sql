-- 0004 — Row-level security, grants and integrity triggers
--
-- Principles:
--   • RLS is ENABLED and FORCED on every table in hub and hub_auth (verified by tests).
--   • Each policy names the role it applies to, so the rules for applicants, staff and jobs are
--     separate and readable.
--   • hub_applicant_rt receives NO privileges on evaluation tables and only column-limited
--     privileges on tables that contain internal fields.
--   • Workflow changes that need extra rules (submit, book, admit, score, decide, delete) go
--     through SECURITY DEFINER functions from 0003; direct UPDATE/INSERT is not granted.

-- ───────────── Additional definer functions ─────────────

grant create on schema hub to hub_definer;
set role hub_definer;

create function hub.can_edit_material(p_department uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
  select hub.has_any_role(array['president', 'coordinator'])
      or (p_department is not null and hub.has_role('department_lead', p_department))
$$;

-- Applicant-safe status: never reveals internal stages (e.g. screened_out) before decisions are released.
create function hub.applicant_status(p_app uuid) returns text
language sql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
  select case
    when a.status = 'withdrawn' then 'withdrawn'
    when a.status = 'draft' then 'draft'
    when exists (select 1 from hub.decisions d where d.application_id = a.id and d.released_at is not null) then 'decision_released'
    when exists (select 1 from hub.interviews i where i.application_id = a.id and i.status in ('scheduled', 'in_progress')) then 'interview_scheduled'
    when exists (select 1 from hub.interviews i where i.application_id = a.id and i.status in ('completed', 'no_show')) then 'interview_completed'
    when a.stage = 'interview' then 'interview_invited'
    else 'under_review'
  end
  from hub.applications a
  where a.id = p_app and a.applicant_user_id = hub.uid()
$$;

create function hub.approve_cycle(p_cycle uuid) returns void
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
begin
  if not hub.has_role('president') then raise exception 'not_authorized'; end if;
  update hub.cycles set approved_by = hub.uid(), approved_at = now() where id = p_cycle and chapter_id = hub.chapter();
  if not found then raise exception 'not_found'; end if;
  perform hub.audit('cycle.approved', 'cycle', p_cycle::text);
end;
$$;

create function hub.record_launch_approval(p_reference text, p_adviser_name text) returns void
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
begin
  if not hub.has_any_role(array['super_admin', 'president']) then raise exception 'not_authorized'; end if;
  if p_reference is null or length(trim(p_reference)) < 5 or p_adviser_name is null or length(trim(p_adviser_name)) < 2 then
    raise exception 'validation: reference';
  end if;
  insert into hub.platform_settings (chapter_id, key, value, updated_by)
  values (hub.chapter(), 'adviser_launch_approval',
          jsonb_build_object('approved', true, 'reference', trim(p_reference), 'adviser', trim(p_adviser_name), 'recorded_at', now()), hub.uid())
  on conflict (chapter_id, key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now();
  perform hub.audit('launch.adviser_approval_recorded', 'chapter', hub.chapter()::text, jsonb_build_object('reference', trim(p_reference)));
end;
$$;

-- Trigger functions run as hub_definer so their checks are not affected by the caller's RLS.
create function hub.trg_guard_form_questions() returns trigger
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  v_status text;
begin
  select status into v_status from hub.form_versions where id = coalesce(new.form_version_id, old.form_version_id);
  if v_status <> 'draft' then
    raise exception 'immutable: published form versions cannot be edited; create a new version';
  end if;
  return coalesce(new, old);
end;
$$;

create function hub.trg_guard_form_versions() returns trigger
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
begin
  if old.status = 'published' and not (new.status = 'retired' and new.version = old.version and new.cycle_id = old.cycle_id) then
    raise exception 'immutable: a published form version can only be retired';
  end if;
  if old.status = 'retired' then
    raise exception 'immutable: retired form versions cannot change';
  end if;
  return new;
end;
$$;

create function hub.trg_guard_material_children() returns trigger
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  v_status text;
begin
  if tg_table_name = 'kit_items' then
    select status into v_status from hub.kits where id = coalesce(new.kit_id, old.kit_id);
  elsif tg_table_name = 'rubric_criteria' then
    select status into v_status from hub.rubrics where id = coalesce(new.rubric_id, old.rubric_id);
  else
    select r.status into v_status from hub.rubric_criteria rc join hub.rubrics r on r.id = rc.rubric_id
    where rc.id = coalesce(new.criterion_id, old.criterion_id);
  end if;
  if v_status <> 'draft' then
    raise exception 'immutable: published kits and rubrics cannot be edited; create a new version';
  end if;
  return coalesce(new, old);
end;
$$;

create function hub.trg_prevent_conflicted_assignment() returns trigger
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
begin
  if exists (
    select 1 from hub.conflict_declarations cd join hub.interviews i on i.application_id = cd.application_id
    where i.id = new.interview_id and cd.staff_member_id = new.staff_member_id
  ) then
    raise exception 'conflict_of_interest: this interviewer declared a conflict with the applicant';
  end if;
  return new;
end;
$$;

reset role;
revoke create on schema hub from hub_definer;

-- hub_owner creates the triggers below, so it needs EXECUTE on the definer trigger functions
-- and on launch_ready (called from the cycle trigger).
grant execute on function hub.trg_guard_form_questions(), hub.trg_guard_form_versions(),
  hub.trg_guard_material_children(), hub.trg_prevent_conflicted_assignment(), hub.launch_ready(uuid)
to hub_owner;

-- Plain invoker trigger functions owned by hub_owner. They compare current_user, which is
-- 'hub_definer' only while a reviewed SECURITY DEFINER workflow function is running.
set role hub_owner;

create function hub.trg_scorecard_lock() returns trigger
language plpgsql
as $$
declare
  v_status text;
begin
  if current_user = 'hub_definer' then
    return coalesce(new, old);
  end if;
  if tg_table_name = 'scorecards' then
    if tg_op = 'DELETE' then raise exception 'immutable: scorecards cannot be deleted'; end if;
    if old.status = 'submitted' then raise exception 'immutable: submitted scorecards change only through an amendment'; end if;
    if new.status <> old.status then raise exception 'immutable: use submit_scorecard'; end if;
    if new.staff_member_id <> old.staff_member_id or new.interview_id <> old.interview_id or new.rubric_id <> old.rubric_id then
      raise exception 'immutable: scorecard ownership cannot change';
    end if;
  else
    if tg_op = 'DELETE' then raise exception 'immutable: scores cannot be deleted'; end if;
    select status into v_status from hub.scorecards where id = old.scorecard_id;
    if v_status = 'submitted' then raise exception 'immutable: submitted scorecards change only through an amendment'; end if;
    if new.scorecard_id <> old.scorecard_id or new.criterion_id <> old.criterion_id then
      raise exception 'immutable: score identity cannot change';
    end if;
  end if;
  return new;
end;
$$;

create function hub.trg_definer_only() returns trigger
language plpgsql
as $$
begin
  if current_user <> 'hub_definer' then
    raise exception 'immutable: % rows change only through reviewed workflow functions', tg_table_name;
  end if;
  return coalesce(new, old);
end;
$$;

create function hub.trg_cycle_open_guard() returns trigger
language plpgsql
as $$
begin
  if new.status = 'open' and (tg_op = 'INSERT' or old.status <> 'open') then
    if new.approved_at is null then
      raise exception 'launch_blocked: the President must approve this cycle before it opens';
    end if;
    if not hub.launch_ready(new.chapter_id) then
      raise exception 'launch_blocked: adult adviser approval must be recorded before applications open with real data';
    end if;
  end if;
  return new;
end;
$$;

create function hub.trg_touch_updated_at() returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger guard_form_questions before insert or update or delete on hub.form_questions
  for each row execute function hub.trg_guard_form_questions();
create trigger guard_form_versions before update on hub.form_versions
  for each row execute function hub.trg_guard_form_versions();
create trigger guard_kit_items before insert or update or delete on hub.kit_items
  for each row execute function hub.trg_guard_material_children();
create trigger guard_rubric_criteria before insert or update or delete on hub.rubric_criteria
  for each row execute function hub.trg_guard_material_children();
create trigger guard_rubric_levels before insert or update or delete on hub.rubric_levels
  for each row execute function hub.trg_guard_material_children();
create trigger scorecard_lock before update or delete on hub.scorecards
  for each row execute function hub.trg_scorecard_lock();
create trigger criterion_score_lock before update or delete on hub.criterion_scores
  for each row execute function hub.trg_scorecard_lock();
create trigger decisions_definer_only before update or delete on hub.decisions
  for each row execute function hub.trg_definer_only();
create trigger decision_rationales_definer_only before update or delete on hub.decision_rationales
  for each row execute function hub.trg_definer_only();
create trigger decision_changes_definer_only before update or delete on hub.decision_changes
  for each row execute function hub.trg_definer_only();
create trigger audit_definer_only before update or delete on hub.audit_events
  for each row execute function hub.trg_definer_only();
create trigger amendments_definer_only before update or delete on hub.scorecard_amendments
  for each row execute function hub.trg_definer_only();
create trigger cycle_open_guard before insert or update on hub.cycles
  for each row execute function hub.trg_cycle_open_guard();
create trigger prevent_conflicted_assignment before insert or update on hub.interview_assignments
  for each row execute function hub.trg_prevent_conflicted_assignment();
create trigger touch_profiles before update on hub.applicant_profiles
  for each row execute function hub.trg_touch_updated_at();
create trigger touch_notes before update on hub.interview_notes
  for each row execute function hub.trg_touch_updated_at();

reset role;

-- ───────────── Enable and force RLS everywhere ─────────────

do $$
declare
  t record;
begin
  for t in select schemaname, tablename from pg_tables where schemaname in ('hub', 'hub_auth') loop
    execute format('alter table %I.%I enable row level security', t.schemaname, t.tablename);
    execute format('alter table %I.%I force row level security', t.schemaname, t.tablename);
  end loop;
end
$$;

-- ───────────── hub_auth (sign-in role only) ─────────────

grant select, insert, update, delete on all tables in schema hub_auth to hub_auth_rt;
do $$
declare
  t record;
begin
  for t in select tablename from pg_tables where schemaname = 'hub_auth' loop
    execute format('create policy auth_rt_all on hub_auth.%I for all to hub_auth_rt using (true) with check (true)', t.tablename);
  end loop;
end
$$;

-- ───────────── Execute privileges ─────────────

revoke execute on all functions in schema hub from public;
revoke execute on all functions in schema hub_auth from public;

grant execute on function
  hub.uid(), hub.chapter(), hub.actor_kind(), hub.my_staff_id(), hub.has_role(text, uuid), hub.has_any_role(text[]),
  hub.is_chapter_staff(), hub.lead_department_ids(), hub.has_breakglass(), hub.has_eval_grant(uuid),
  hub.application_cycle(uuid), hub.application_department_ids(uuid), hub.is_conflicted(uuid), hub.is_assigned(uuid),
  hub.interview_application(uuid), hub.has_submitted_scorecard(uuid), hub.owns_application(uuid),
  hub.cycle_is_public(uuid), hub.application_editable(uuid), hub.can_see_application(uuid),
  hub.can_see_evaluations(uuid), hub.can_see_panel_material(uuid), hub.can_edit_material(uuid), hub.launch_ready(uuid),
  hub.audit(text, text, text, jsonb), hub.enqueue_email(text, uuid, text, text, text, integer, text, timestamptz)
to hub_applicant_rt, hub_staff_rt, hub_jobs_rt;

grant execute on function
  hub.submit_application(uuid), hub.withdraw_application(uuid, text), hub.applicant_status(uuid),
  hub.available_slots(uuid), hub.book_interview(uuid, uuid), hub.reschedule_interview(uuid, uuid),
  hub.applicant_meeting_link(uuid), hub.applicant_panel(uuid), hub.respond_offer(uuid, text),
  hub.request_deletion(text), hub.create_guardian_request(text, text, text, integer),
  hub.acknowledge_guardian(text, text), hub.guardian_token_info(text)
to hub_applicant_rt;

grant execute on function
  hub.cancel_interview(uuid, text), hub.enter_room(uuid), hub.room_heartbeat(uuid), hub.leave_room(uuid),
  hub.room_state(uuid), hub.guardian_status(uuid)
to hub_applicant_rt, hub_staff_rt;

grant execute on function
  hub.set_stage(uuid, text, text), hub.generate_slots(uuid, timestamptz, timestamptz, text, uuid, integer),
  hub.set_meeting_link(uuid, text), hub.present_interviewers(uuid), hub.admit_applicant(uuid),
  hub.override_admission(uuid, text), hub.deny_applicant(uuid), hub.record_attendance(uuid, text, text),
  hub.complete_interview(uuid), hub.start_scorecard(uuid), hub.submit_scorecard(uuid),
  hub.amend_scorecard(uuid, jsonb, text), hub.finalize_decision(uuid, text, uuid, text, integer),
  hub.change_decision(uuid, text, uuid, text, text, integer), hub.schedule_release(uuid, timestamptz),
  hub.grant_access(uuid, text, uuid, text, integer), hub.revoke_access(uuid), hub.execute_deletion(uuid, text),
  hub.usage_snapshot(), hub.approve_cycle(uuid), hub.record_launch_approval(text, text),
  hub.notify(uuid, text, text, text, text), hub.notify_role(text, text, text, text, text), hub.pick_panel(uuid, uuid, timestamptz, timestamptz, text, uuid, integer),
  hub.lead_track(uuid)
to hub_staff_rt;

grant execute on function hub.release_due_batches(uuid), hub.retention_report() to hub_staff_rt, hub_jobs_rt;
grant execute on function hub.notify(uuid, text, text, text, text), hub.notify_role(text, text, text, text, text) to hub_jobs_rt;

-- ───────────── Shared reference data ─────────────

grant select on hub.organizations, hub.chapters to hub_applicant_rt, hub_staff_rt, hub_jobs_rt;
create policy org_read_app on hub.organizations for select to hub_applicant_rt, hub_staff_rt, hub_jobs_rt using (true);
create policy chapters_read on hub.chapters for select to hub_applicant_rt, hub_staff_rt, hub_jobs_rt using (true);

grant select on hub.platform_settings to hub_applicant_rt, hub_staff_rt, hub_jobs_rt;
grant insert, update on hub.platform_settings to hub_staff_rt;
create policy settings_public on hub.platform_settings for select to hub_applicant_rt
  using (key in ('data_mode', 'adviser_launch_approval', 'support_contact'));
create policy settings_staff_read on hub.platform_settings for select to hub_staff_rt
  using (chapter_id = hub.chapter() and hub.is_chapter_staff());
create policy settings_admin_insert on hub.platform_settings for insert to hub_staff_rt
  with check (chapter_id = hub.chapter() and hub.has_role('super_admin') and key not in ('adviser_launch_approval'));
create policy settings_admin_update on hub.platform_settings for update to hub_staff_rt
  using (chapter_id = hub.chapter() and hub.has_role('super_admin') and key not in ('adviser_launch_approval'))
  with check (chapter_id = hub.chapter() and key not in ('adviser_launch_approval'));
create policy settings_jobs on hub.platform_settings for select to hub_jobs_rt using (chapter_id = hub.chapter());

grant select on hub.departments to hub_applicant_rt, hub_staff_rt, hub_jobs_rt;
grant insert, update on hub.departments to hub_staff_rt;
create policy departments_public on hub.departments for select to hub_applicant_rt using (active);
create policy departments_staff on hub.departments for select to hub_staff_rt using (chapter_id = hub.chapter() and hub.is_chapter_staff());
create policy departments_write on hub.departments for insert to hub_staff_rt
  with check (chapter_id = hub.chapter() and hub.has_any_role(array['super_admin', 'president', 'coordinator']));
create policy departments_update on hub.departments for update to hub_staff_rt
  using (chapter_id = hub.chapter() and hub.has_any_role(array['super_admin', 'president', 'coordinator']))
  with check (chapter_id = hub.chapter());
create policy departments_jobs on hub.departments for select to hub_jobs_rt using (chapter_id = hub.chapter());

-- ───────────── Staff and roles ─────────────

grant select, insert, update on hub.staff_members to hub_staff_rt;
grant select (id, chapter_id, user_id, display_name, email, status) on hub.staff_members to hub_jobs_rt;
create policy staff_read on hub.staff_members for select to hub_staff_rt
  using (chapter_id = hub.chapter() and (hub.is_chapter_staff() or user_id = hub.uid()));
create policy staff_insert on hub.staff_members for insert to hub_staff_rt
  with check (chapter_id = hub.chapter() and hub.has_any_role(array['super_admin', 'president', 'coordinator']));
create policy staff_update_admin on hub.staff_members for update to hub_staff_rt
  using (chapter_id = hub.chapter() and hub.has_any_role(array['super_admin', 'president']))
  with check (chapter_id = hub.chapter());
create policy staff_update_self on hub.staff_members for update to hub_staff_rt
  using (chapter_id = hub.chapter() and user_id = hub.uid())
  with check (chapter_id = hub.chapter() and user_id = hub.uid());
create policy staff_jobs on hub.staff_members for select to hub_jobs_rt using (chapter_id = hub.chapter());

grant select, insert, update on hub.role_assignments to hub_staff_rt;
create policy roles_read on hub.role_assignments for select to hub_staff_rt
  using (chapter_id = hub.chapter() and (staff_member_id = hub.my_staff_id()
         or hub.has_any_role(array['super_admin', 'president', 'coordinator', 'department_lead'])));
create policy roles_insert on hub.role_assignments for insert to hub_staff_rt
  with check (chapter_id = hub.chapter() and (
    hub.has_role('super_admin')
    or (hub.has_role('president') and role <> 'super_admin')
    or (hub.has_role('coordinator') and role = 'interviewer')));
create policy roles_update on hub.role_assignments for update to hub_staff_rt
  using (chapter_id = hub.chapter() and (
    hub.has_role('super_admin')
    or (hub.has_role('president') and role <> 'super_admin')
    or (hub.has_role('coordinator') and role = 'interviewer')))
  with check (chapter_id = hub.chapter() and (
    hub.has_role('super_admin')
    or (hub.has_role('president') and role <> 'super_admin')
    or (hub.has_role('coordinator') and role = 'interviewer')));

grant select on hub.access_grants to hub_staff_rt;
create policy grants_read on hub.access_grants for select to hub_staff_rt
  using (chapter_id = hub.chapter() and (staff_member_id = hub.my_staff_id() or hub.has_any_role(array['super_admin', 'president'])));

-- ───────────── Cycles, tracks, forms ─────────────

grant select on hub.cycles, hub.tracks, hub.form_versions, hub.form_questions to hub_applicant_rt, hub_staff_rt;
grant select on hub.cycles, hub.tracks to hub_jobs_rt;
grant insert, update on hub.cycles, hub.tracks, hub.form_versions to hub_staff_rt;
grant insert, update, delete on hub.form_questions to hub_staff_rt;

create policy cycles_public on hub.cycles for select to hub_applicant_rt
  using (status in ('open', 'reviewing', 'interviewing', 'deliberating', 'decided'));
create policy cycles_staff on hub.cycles for select to hub_staff_rt using (chapter_id = hub.chapter() and hub.is_chapter_staff());
create policy cycles_insert on hub.cycles for insert to hub_staff_rt
  with check (chapter_id = hub.chapter() and hub.has_any_role(array['president', 'coordinator']));
create policy cycles_update on hub.cycles for update to hub_staff_rt
  using (chapter_id = hub.chapter() and hub.has_any_role(array['president', 'coordinator']))
  with check (chapter_id = hub.chapter());
create policy cycles_jobs on hub.cycles for select to hub_jobs_rt using (chapter_id = hub.chapter());

create policy tracks_public on hub.tracks for select to hub_applicant_rt
  using (status = 'active' and hub.cycle_is_public(cycle_id));
create policy tracks_staff on hub.tracks for select to hub_staff_rt using (chapter_id = hub.chapter() and hub.is_chapter_staff());
create policy tracks_insert on hub.tracks for insert to hub_staff_rt
  with check (chapter_id = hub.chapter() and hub.can_edit_material(department_id));
create policy tracks_update on hub.tracks for update to hub_staff_rt
  using (chapter_id = hub.chapter() and hub.can_edit_material(department_id))
  with check (chapter_id = hub.chapter() and hub.can_edit_material(department_id));
create policy tracks_jobs on hub.tracks for select to hub_jobs_rt using (chapter_id = hub.chapter());

create policy forms_public on hub.form_versions for select to hub_applicant_rt
  using (status = 'published' and hub.cycle_is_public(cycle_id));
create policy forms_staff on hub.form_versions for select to hub_staff_rt using (chapter_id = hub.chapter() and hub.is_chapter_staff());
create policy forms_insert on hub.form_versions for insert to hub_staff_rt
  with check (chapter_id = hub.chapter() and hub.has_any_role(array['president', 'coordinator']));
create policy forms_update on hub.form_versions for update to hub_staff_rt
  using (chapter_id = hub.chapter() and hub.has_any_role(array['president', 'coordinator']))
  with check (chapter_id = hub.chapter());

create policy questions_public on hub.form_questions for select to hub_applicant_rt
  using (exists (select 1 from hub.form_versions fv where fv.id = form_version_id));
create policy questions_staff on hub.form_questions for select to hub_staff_rt using (chapter_id = hub.chapter() and hub.is_chapter_staff());
create policy questions_insert on hub.form_questions for insert to hub_staff_rt
  with check (chapter_id = hub.chapter() and (hub.has_any_role(array['president', 'coordinator'])
              or (track_id is not null and hub.can_edit_material((select t.department_id from hub.tracks t where t.id = track_id)))));
create policy questions_update on hub.form_questions for update to hub_staff_rt
  using (chapter_id = hub.chapter() and (hub.has_any_role(array['president', 'coordinator'])
         or (track_id is not null and hub.can_edit_material((select t.department_id from hub.tracks t where t.id = track_id)))))
  with check (chapter_id = hub.chapter());
create policy questions_delete on hub.form_questions for delete to hub_staff_rt
  using (chapter_id = hub.chapter() and (hub.has_any_role(array['president', 'coordinator'])
         or (track_id is not null and hub.can_edit_material((select t.department_id from hub.tracks t where t.id = track_id)))));

-- ───────────── Applicant data ─────────────

grant select, insert, update on hub.applicant_profiles to hub_applicant_rt;
grant select on hub.applicant_profiles to hub_staff_rt;
grant select (user_id, first_name, preferred_name, contact_email) on hub.applicant_profiles to hub_jobs_rt;
create policy profiles_own on hub.applicant_profiles for all to hub_applicant_rt
  using (user_id = hub.uid()) with check (user_id = hub.uid());
create policy profiles_staff on hub.applicant_profiles for select to hub_staff_rt
  using (exists (select 1 from hub.applications a where a.applicant_user_id = user_id and a.chapter_id = hub.chapter()
                 and hub.can_see_application(a.id)));
create policy profiles_jobs on hub.applicant_profiles for select to hub_jobs_rt
  using (exists (select 1 from hub.applications a where a.applicant_user_id = user_id and a.chapter_id = hub.chapter()));

grant select, insert, update on hub.guardian_contacts to hub_applicant_rt;
grant select on hub.guardian_contacts to hub_staff_rt;
create policy guardian_own on hub.guardian_contacts for all to hub_applicant_rt
  using (applicant_user_id = hub.uid()) with check (applicant_user_id = hub.uid());
create policy guardian_staff on hub.guardian_contacts for select to hub_staff_rt
  using (hub.has_any_role(array['president', 'coordinator'])
         and exists (select 1 from hub.applications a where a.applicant_user_id = guardian_contacts.applicant_user_id
                     and a.chapter_id = hub.chapter()));

grant select (id, applicant_user_id, created_at, expires_at, acknowledged_at, sent_count) on hub.guardian_acknowledgments to hub_applicant_rt;
grant select on hub.guardian_acknowledgments to hub_staff_rt;
create policy guardian_ack_own on hub.guardian_acknowledgments for select to hub_applicant_rt using (applicant_user_id = hub.uid());
create policy guardian_ack_staff on hub.guardian_acknowledgments for select to hub_staff_rt
  using (hub.has_any_role(array['president', 'coordinator'])
         and exists (select 1 from hub.applications a where a.applicant_user_id = guardian_acknowledgments.applicant_user_id
                     and a.chapter_id = hub.chapter()));

-- Applicants see their applications WITHOUT the internal "stage" column.
grant select (id, chapter_id, cycle_id, applicant_user_id, form_version_id, status, submitted_at, withdrawn_at, created_at, updated_at)
  on hub.applications to hub_applicant_rt;
grant insert (chapter_id, cycle_id, applicant_user_id, form_version_id) on hub.applications to hub_applicant_rt;
grant select on hub.applications to hub_staff_rt;
grant select (id, chapter_id, cycle_id, applicant_user_id, status) on hub.applications to hub_jobs_rt;
create policy apps_own_read on hub.applications for select to hub_applicant_rt using (applicant_user_id = hub.uid());
create policy apps_own_insert on hub.applications for insert to hub_applicant_rt
  with check (applicant_user_id = hub.uid()
              and exists (select 1 from hub.cycles c where c.id = applications.cycle_id and c.chapter_id = applications.chapter_id
                          and c.status = 'open'
                          and (c.opens_at is null or now() >= c.opens_at) and (c.closes_at is null or now() < c.closes_at))
              and exists (select 1 from hub.form_versions fv where fv.id = applications.form_version_id
                          and fv.cycle_id = applications.cycle_id and fv.status = 'published')
              and exists (select 1 from hub.applicant_profiles p where p.user_id = hub.uid()));
create policy apps_staff on hub.applications for select to hub_staff_rt
  using (chapter_id = hub.chapter() and hub.can_see_application(id));
create policy apps_jobs on hub.applications for select to hub_jobs_rt using (chapter_id = hub.chapter());

grant select, insert, update, delete on hub.application_choices to hub_applicant_rt;
grant select on hub.application_choices to hub_staff_rt;
create policy choices_own_read on hub.application_choices for select to hub_applicant_rt using (hub.owns_application(application_id));
create policy choices_own_insert on hub.application_choices for insert to hub_applicant_rt with check (hub.application_editable(application_id));
create policy choices_own_update on hub.application_choices for update to hub_applicant_rt
  using (hub.application_editable(application_id)) with check (hub.application_editable(application_id));
create policy choices_own_delete on hub.application_choices for delete to hub_applicant_rt using (hub.application_editable(application_id));
create policy choices_staff on hub.application_choices for select to hub_staff_rt
  using (chapter_id = hub.chapter() and hub.can_see_application(application_id));

grant select, insert, update on hub.application_answers to hub_applicant_rt;
grant select on hub.application_answers to hub_staff_rt;
create policy answers_own_read on hub.application_answers for select to hub_applicant_rt using (hub.owns_application(application_id));
create policy answers_own_insert on hub.application_answers for insert to hub_applicant_rt with check (hub.application_editable(application_id));
create policy answers_own_update on hub.application_answers for update to hub_applicant_rt
  using (hub.application_editable(application_id)) with check (hub.application_editable(application_id));
create policy answers_staff on hub.application_answers for select to hub_staff_rt
  using (chapter_id = hub.chapter() and hub.can_see_application(application_id));

grant select on hub.application_revisions, hub.stage_transitions to hub_staff_rt;
create policy revisions_staff on hub.application_revisions for select to hub_staff_rt
  using (chapter_id = hub.chapter() and hub.can_see_application(application_id));
create policy transitions_staff on hub.stage_transitions for select to hub_staff_rt
  using (chapter_id = hub.chapter() and hub.can_see_application(application_id));

grant select, insert on hub.application_reviews to hub_staff_rt;
create policy reviews_read on hub.application_reviews for select to hub_staff_rt
  using (chapter_id = hub.chapter() and (reviewer_staff_id = hub.my_staff_id() or hub.can_see_evaluations(application_id)));
create policy reviews_insert on hub.application_reviews for insert to hub_staff_rt
  with check (chapter_id = hub.chapter() and reviewer_staff_id = hub.my_staff_id() and not hub.is_conflicted(application_id)
              and (hub.has_role('president') or hub.has_role('department_lead', (select t.department_id from hub.tracks t where t.id = track_id))));

grant select, insert on hub.conflict_declarations to hub_staff_rt;
create policy conflicts_read on hub.conflict_declarations for select to hub_staff_rt
  using (chapter_id = hub.chapter() and (staff_member_id = hub.my_staff_id() or hub.has_any_role(array['president', 'coordinator'])));
create policy conflicts_insert on hub.conflict_declarations for insert to hub_staff_rt
  with check (chapter_id = hub.chapter() and staff_member_id = hub.my_staff_id());

-- ───────────── Interview materials ─────────────

grant select, insert, update on hub.competencies, hub.questions, hub.kits, hub.rubrics to hub_staff_rt;
grant select, insert, update, delete on hub.kit_items, hub.rubric_criteria, hub.rubric_levels to hub_staff_rt;

create policy competencies_read on hub.competencies for select to hub_staff_rt using (chapter_id = hub.chapter() and hub.is_chapter_staff());
create policy competencies_write on hub.competencies for insert to hub_staff_rt with check (chapter_id = hub.chapter() and hub.can_edit_material(null));
create policy competencies_update on hub.competencies for update to hub_staff_rt
  using (chapter_id = hub.chapter() and hub.can_edit_material(null)) with check (chapter_id = hub.chapter());

create policy questions_bank_read on hub.questions for select to hub_staff_rt using (chapter_id = hub.chapter() and hub.is_chapter_staff());
create policy questions_bank_insert on hub.questions for insert to hub_staff_rt with check (chapter_id = hub.chapter() and hub.can_edit_material(department_id));
create policy questions_bank_update on hub.questions for update to hub_staff_rt
  using (chapter_id = hub.chapter() and hub.can_edit_material(department_id)) with check (chapter_id = hub.chapter() and hub.can_edit_material(department_id));

create policy kits_read on hub.kits for select to hub_staff_rt using (chapter_id = hub.chapter() and hub.is_chapter_staff());
create policy kits_insert on hub.kits for insert to hub_staff_rt with check (chapter_id = hub.chapter() and hub.can_edit_material(department_id));
create policy kits_update on hub.kits for update to hub_staff_rt
  using (chapter_id = hub.chapter() and hub.can_edit_material(department_id)) with check (chapter_id = hub.chapter() and hub.can_edit_material(department_id));

create policy kit_items_read on hub.kit_items for select to hub_staff_rt using (chapter_id = hub.chapter() and hub.is_chapter_staff());
create policy kit_items_write on hub.kit_items for all to hub_staff_rt
  using (chapter_id = hub.chapter() and exists (select 1 from hub.kits k where k.id = kit_id and hub.can_edit_material(k.department_id)))
  with check (chapter_id = hub.chapter() and exists (select 1 from hub.kits k where k.id = kit_id and hub.can_edit_material(k.department_id)));

create policy rubrics_read on hub.rubrics for select to hub_staff_rt using (chapter_id = hub.chapter() and hub.is_chapter_staff());
create policy rubrics_insert on hub.rubrics for insert to hub_staff_rt with check (chapter_id = hub.chapter() and hub.can_edit_material(department_id));
create policy rubrics_update on hub.rubrics for update to hub_staff_rt
  using (chapter_id = hub.chapter() and hub.can_edit_material(department_id)) with check (chapter_id = hub.chapter() and hub.can_edit_material(department_id));

create policy criteria_read on hub.rubric_criteria for select to hub_staff_rt using (chapter_id = hub.chapter() and hub.is_chapter_staff());
create policy criteria_write on hub.rubric_criteria for all to hub_staff_rt
  using (chapter_id = hub.chapter() and exists (select 1 from hub.rubrics r where r.id = rubric_id and hub.can_edit_material(r.department_id)))
  with check (chapter_id = hub.chapter() and exists (select 1 from hub.rubrics r where r.id = rubric_id and hub.can_edit_material(r.department_id)));

create policy levels_read on hub.rubric_levels for select to hub_staff_rt using (chapter_id = hub.chapter() and hub.is_chapter_staff());
create policy levels_write on hub.rubric_levels for all to hub_staff_rt
  using (chapter_id = hub.chapter() and exists (select 1 from hub.rubric_criteria rc join hub.rubrics r on r.id = rc.rubric_id
                                                 where rc.id = criterion_id and hub.can_edit_material(r.department_id)))
  with check (chapter_id = hub.chapter() and exists (select 1 from hub.rubric_criteria rc join hub.rubrics r on r.id = rc.rubric_id
                                                      where rc.id = criterion_id and hub.can_edit_material(r.department_id)));

-- ───────────── Scheduling ─────────────

grant select on hub.locations to hub_applicant_rt, hub_staff_rt;
grant insert, update on hub.locations to hub_staff_rt;
create policy locations_public on hub.locations for select to hub_applicant_rt using (active);
create policy locations_staff on hub.locations for select to hub_staff_rt using (chapter_id = hub.chapter() and hub.is_chapter_staff());
create policy locations_write on hub.locations for insert to hub_staff_rt with check (chapter_id = hub.chapter() and hub.has_any_role(array['president', 'coordinator']));
create policy locations_update on hub.locations for update to hub_staff_rt
  using (chapter_id = hub.chapter() and hub.has_any_role(array['president', 'coordinator'])) with check (chapter_id = hub.chapter());

grant select, insert, delete on hub.availability to hub_staff_rt;
create policy availability_read on hub.availability for select to hub_staff_rt
  using (chapter_id = hub.chapter() and (staff_member_id = hub.my_staff_id()
         or hub.has_any_role(array['president', 'coordinator', 'department_lead'])));
create policy availability_insert on hub.availability for insert to hub_staff_rt
  with check (chapter_id = hub.chapter() and (staff_member_id = hub.my_staff_id() or hub.has_any_role(array['president', 'coordinator'])));
create policy availability_delete on hub.availability for delete to hub_staff_rt
  using (chapter_id = hub.chapter() and (staff_member_id = hub.my_staff_id() or hub.has_any_role(array['president', 'coordinator'])));

grant select, update (status) on hub.interview_slots to hub_staff_rt;
create policy slots_read on hub.interview_slots for select to hub_staff_rt using (chapter_id = hub.chapter() and hub.is_chapter_staff());
create policy slots_update on hub.interview_slots for update to hub_staff_rt
  using (chapter_id = hub.chapter() and status = 'open' and (hub.has_any_role(array['president', 'coordinator'])
         or hub.has_role('department_lead', (select t.department_id from hub.tracks t where t.id = track_id))))
  with check (status in ('open', 'cancelled'));

grant select (id, chapter_id, cycle_id, application_id, track_id, starts_at, ends_at, mode, location_id, status, reschedule_count)
  on hub.interviews to hub_applicant_rt;
grant select on hub.interviews to hub_staff_rt;
grant select (id, chapter_id, cycle_id, application_id, track_id, starts_at, ends_at, mode, status) on hub.interviews to hub_jobs_rt;
create policy interviews_own on hub.interviews for select to hub_applicant_rt using (hub.owns_application(application_id));
create policy interviews_staff on hub.interviews for select to hub_staff_rt
  using (chapter_id = hub.chapter() and (hub.is_assigned(id) or hub.can_see_application(application_id)));
create policy interviews_jobs on hub.interviews for select to hub_jobs_rt using (chapter_id = hub.chapter());

grant select, insert, delete on hub.interview_assignments to hub_staff_rt;
grant select on hub.interview_assignments to hub_jobs_rt;
create policy assignments_read on hub.interview_assignments for select to hub_staff_rt
  using (chapter_id = hub.chapter() and (staff_member_id = hub.my_staff_id() or hub.is_assigned(interview_id)
         or hub.can_see_application(hub.interview_application(interview_id))));
create policy assignments_insert on hub.interview_assignments for insert to hub_staff_rt
  with check (chapter_id = hub.chapter() and (hub.has_any_role(array['president', 'coordinator'])
              or hub.has_role('department_lead', (select t.department_id from hub.interviews i join hub.tracks t on t.id = i.track_id where i.id = interview_id))));
create policy assignments_delete on hub.interview_assignments for delete to hub_staff_rt
  using (chapter_id = hub.chapter() and (hub.has_any_role(array['president', 'coordinator'])
         or hub.has_role('department_lead', (select t.department_id from hub.interviews i join hub.tracks t on t.id = i.track_id where i.id = interview_id))));
create policy assignments_jobs on hub.interview_assignments for select to hub_jobs_rt using (chapter_id = hub.chapter());

grant select (id, interview_id, user_id, role, status, admitted_at) on hub.room_presence to hub_applicant_rt;
grant select on hub.room_presence to hub_staff_rt;
create policy presence_own on hub.room_presence for select to hub_applicant_rt using (user_id = hub.uid());
create policy presence_staff on hub.room_presence for select to hub_staff_rt
  using (chapter_id = hub.chapter() and (hub.is_assigned(interview_id) or hub.has_any_role(array['president', 'coordinator'])));

grant select on hub.admission_overrides, hub.attendance_events to hub_staff_rt;
create policy overrides_read on hub.admission_overrides for select to hub_staff_rt
  using (chapter_id = hub.chapter() and hub.has_any_role(array['super_admin', 'president', 'coordinator']));
create policy attendance_read on hub.attendance_events for select to hub_staff_rt
  using (chapter_id = hub.chapter() and (hub.is_assigned(interview_id) or hub.has_any_role(array['president', 'coordinator'])));

grant select, insert on hub.device_checks to hub_applicant_rt;
grant select on hub.device_checks to hub_staff_rt;
create policy device_own on hub.device_checks for all to hub_applicant_rt using (user_id = hub.uid()) with check (user_id = hub.uid() and chapter_id = hub.chapter());
create policy device_staff on hub.device_checks for select to hub_staff_rt
  using (chapter_id = hub.chapter() and hub.has_any_role(array['president', 'coordinator']));

-- ───────────── Evaluation (no applicant privileges at all) ─────────────

grant select, update (recommendation, summary) on hub.scorecards to hub_staff_rt;
grant select (id, chapter_id, interview_id, staff_member_id, status, submitted_at) on hub.scorecards to hub_jobs_rt;
-- Others' scorecards are visible only once SUBMITTED, and only to panelists who have submitted
-- their own (independent scoring) or to leadership with evaluation access.
create policy scorecards_read on hub.scorecards for select to hub_staff_rt
  using (chapter_id = hub.chapter() and (staff_member_id = hub.my_staff_id()
         or (status = 'submitted' and (hub.can_see_panel_material(interview_id)
                                       or hub.can_see_evaluations(hub.interview_application(interview_id))))));
create policy scorecards_update_own on hub.scorecards for update to hub_staff_rt
  using (chapter_id = hub.chapter() and staff_member_id = hub.my_staff_id() and status = 'draft')
  with check (staff_member_id = hub.my_staff_id());
create policy scorecards_jobs on hub.scorecards for select to hub_jobs_rt using (chapter_id = hub.chapter());

grant select, update (score, evidence) on hub.criterion_scores to hub_staff_rt;
create policy scores_read on hub.criterion_scores for select to hub_staff_rt
  using (chapter_id = hub.chapter() and exists (select 1 from hub.scorecards s where s.id = scorecard_id));
create policy scores_update_own on hub.criterion_scores for update to hub_staff_rt
  using (chapter_id = hub.chapter() and exists (select 1 from hub.scorecards s where s.id = scorecard_id
                                                and s.staff_member_id = hub.my_staff_id() and s.status = 'draft'))
  with check (chapter_id = hub.chapter());

grant select on hub.scorecard_amendments to hub_staff_rt;
create policy amendments_read on hub.scorecard_amendments for select to hub_staff_rt
  using (chapter_id = hub.chapter() and exists (select 1 from hub.scorecards s where s.id = scorecard_id));

grant select, insert, update (body) on hub.interview_notes to hub_staff_rt;
create policy notes_read on hub.interview_notes for select to hub_staff_rt
  using (chapter_id = hub.chapter() and (author_staff_id = hub.my_staff_id()
         or (visibility = 'panel' and (hub.can_see_panel_material(interview_id)
                                       or hub.can_see_evaluations(hub.interview_application(interview_id))))));
create policy notes_insert on hub.interview_notes for insert to hub_staff_rt
  with check (chapter_id = hub.chapter() and author_staff_id = hub.my_staff_id() and hub.is_assigned(interview_id));
create policy notes_update on hub.interview_notes for update to hub_staff_rt
  using (chapter_id = hub.chapter() and author_staff_id = hub.my_staff_id())
  with check (author_staff_id = hub.my_staff_id());

grant select, insert on hub.deliberation_entries, hub.decision_proposals to hub_staff_rt;
create policy deliberation_read on hub.deliberation_entries for select to hub_staff_rt
  using (chapter_id = hub.chapter() and hub.can_see_evaluations(application_id));
create policy deliberation_insert on hub.deliberation_entries for insert to hub_staff_rt
  with check (chapter_id = hub.chapter() and author_staff_id = hub.my_staff_id() and hub.can_see_evaluations(application_id));
create policy proposals_read on hub.decision_proposals for select to hub_staff_rt
  using (chapter_id = hub.chapter() and hub.can_see_evaluations(application_id));
create policy proposals_insert on hub.decision_proposals for insert to hub_staff_rt
  with check (chapter_id = hub.chapter() and proposed_by_staff_id = hub.my_staff_id() and not hub.is_conflicted(application_id)
              and (hub.has_role('president')
                   or (track_id is not null and hub.has_role('department_lead', (select t.department_id from hub.tracks t where t.id = track_id)))));

-- ───────────── Decisions ─────────────

grant select (id, application_id, track_id, outcome, released_at, version) on hub.decisions to hub_applicant_rt;
grant select on hub.decisions to hub_staff_rt;
grant select (id, chapter_id, cycle_id, application_id, outcome, release_batch_id, released_at) on hub.decisions to hub_jobs_rt;
create policy decisions_own_released on hub.decisions for select to hub_applicant_rt
  using (released_at is not null and released_at <= now() and hub.owns_application(application_id));
create policy decisions_staff on hub.decisions for select to hub_staff_rt
  using (chapter_id = hub.chapter() and (hub.has_any_role(array['president', 'coordinator']) or hub.can_see_evaluations(application_id)));
create policy decisions_jobs on hub.decisions for select to hub_jobs_rt using (chapter_id = hub.chapter());

grant select on hub.decision_rationales, hub.decision_changes to hub_staff_rt;
create policy rationales_read on hub.decision_rationales for select to hub_staff_rt
  using (chapter_id = hub.chapter() and hub.can_see_evaluations((select d.application_id from hub.decisions d where d.id = decision_id)));
create policy changes_read on hub.decision_changes for select to hub_staff_rt
  using (chapter_id = hub.chapter() and hub.can_see_evaluations((select d.application_id from hub.decisions d where d.id = decision_id)));

grant select on hub.release_batches to hub_staff_rt, hub_jobs_rt;
create policy batches_read on hub.release_batches for select to hub_staff_rt
  using (chapter_id = hub.chapter() and hub.has_any_role(array['president', 'coordinator']));
create policy batches_jobs on hub.release_batches for select to hub_jobs_rt using (chapter_id = hub.chapter());

grant select on hub.offers to hub_applicant_rt, hub_staff_rt;
create policy offers_own on hub.offers for select to hub_applicant_rt
  using (exists (select 1 from hub.decisions d where d.id = decision_id));
create policy offers_staff on hub.offers for select to hub_staff_rt
  using (chapter_id = hub.chapter() and exists (select 1 from hub.decisions d where d.id = decision_id));

-- ───────────── Notifications, email, jobs, usage ─────────────

grant select, update (read_at) on hub.notifications to hub_applicant_rt, hub_staff_rt;
grant select, insert on hub.notifications to hub_jobs_rt;
create policy notifications_own_app on hub.notifications for select to hub_applicant_rt using (user_id = hub.uid());
create policy notifications_own_app_update on hub.notifications for update to hub_applicant_rt using (user_id = hub.uid()) with check (user_id = hub.uid());
create policy notifications_own_staff on hub.notifications for select to hub_staff_rt using (user_id = hub.uid());
create policy notifications_own_staff_update on hub.notifications for update to hub_staff_rt using (user_id = hub.uid()) with check (user_id = hub.uid());
create policy notifications_jobs on hub.notifications for all to hub_jobs_rt using (chapter_id = hub.chapter()) with check (chapter_id = hub.chapter());

grant select, update (status, sent_at) on hub.outbound_emails to hub_staff_rt;
grant select, update on hub.outbound_emails to hub_jobs_rt;
create policy outbox_staff on hub.outbound_emails for select to hub_staff_rt
  using (chapter_id = hub.chapter() and hub.has_any_role(array['super_admin', 'president', 'coordinator']));
create policy outbox_staff_mark on hub.outbound_emails for update to hub_staff_rt
  using (chapter_id = hub.chapter() and status in ('manual', 'failed') and hub.has_any_role(array['super_admin', 'president', 'coordinator']))
  with check (status in ('manually_sent', 'cancelled', 'manual'));
create policy outbox_jobs on hub.outbound_emails for all to hub_jobs_rt using (chapter_id = hub.chapter()) with check (chapter_id = hub.chapter());

grant select, insert, update on hub.jobs to hub_jobs_rt;
grant select on hub.jobs to hub_staff_rt;
create policy jobs_all on hub.jobs for all to hub_jobs_rt using (chapter_id = hub.chapter()) with check (chapter_id = hub.chapter());
create policy jobs_staff on hub.jobs for select to hub_staff_rt using (chapter_id = hub.chapter() and hub.has_any_role(array['super_admin', 'president']));

grant select, insert on hub.video_usage_ledger to hub_jobs_rt;
grant select on hub.video_usage_ledger to hub_staff_rt;
create policy video_jobs on hub.video_usage_ledger for all to hub_jobs_rt using (chapter_id = hub.chapter()) with check (chapter_id = hub.chapter());
create policy video_staff on hub.video_usage_ledger for select to hub_staff_rt
  using (chapter_id = hub.chapter() and hub.has_any_role(array['super_admin', 'president', 'coordinator']));

-- ───────────── Privacy and compliance ─────────────

grant select on hub.privacy_notices to hub_applicant_rt, hub_staff_rt;
grant insert, update on hub.privacy_notices to hub_staff_rt;
create policy notices_public on hub.privacy_notices for select to hub_applicant_rt using (true);
create policy notices_staff on hub.privacy_notices for select to hub_staff_rt using (chapter_id = hub.chapter() and hub.is_chapter_staff());
create policy notices_write on hub.privacy_notices for insert to hub_staff_rt
  with check (chapter_id = hub.chapter() and hub.has_any_role(array['super_admin', 'president']));
create policy notices_update on hub.privacy_notices for update to hub_staff_rt
  using (chapter_id = hub.chapter() and hub.has_any_role(array['super_admin', 'president'])) with check (chapter_id = hub.chapter());

grant select, insert on hub.consent_records to hub_applicant_rt, hub_staff_rt;
create policy consent_own on hub.consent_records for select to hub_applicant_rt using (user_id = hub.uid());
create policy consent_own_insert on hub.consent_records for insert to hub_applicant_rt
  with check (user_id = hub.uid() and kind = 'privacy_notice' and chapter_id = hub.chapter());
create policy consent_staff_read on hub.consent_records for select to hub_staff_rt
  using (chapter_id = hub.chapter() and (user_id = hub.uid() or hub.has_any_role(array['super_admin', 'president'])));
create policy consent_staff_insert on hub.consent_records for insert to hub_staff_rt
  with check (chapter_id = hub.chapter() and user_id = hub.uid() and kind = 'staff_confidentiality');

grant select, update (mode, adviser_review_ref, activated_by, activated_at) on hub.retention_policies to hub_staff_rt;
grant select on hub.retention_reports to hub_staff_rt;
create policy retention_read on hub.retention_policies for select to hub_staff_rt
  using (chapter_id = hub.chapter() and hub.has_any_role(array['super_admin', 'president']));
create policy retention_update on hub.retention_policies for update to hub_staff_rt
  using (chapter_id = hub.chapter() and hub.has_role('super_admin')) with check (chapter_id = hub.chapter());
create policy retention_reports_read on hub.retention_reports for select to hub_staff_rt
  using (chapter_id = hub.chapter() and hub.has_any_role(array['super_admin', 'president']));

grant select on hub.deletion_requests to hub_applicant_rt;
grant select, insert on hub.deletion_requests to hub_staff_rt;
create policy deletions_own on hub.deletion_requests for select to hub_applicant_rt using (subject_user_id = hub.uid());
create policy deletions_staff on hub.deletion_requests for select to hub_staff_rt
  using (chapter_id = hub.chapter() and hub.has_any_role(array['super_admin', 'president', 'coordinator']));
create policy deletions_staff_log on hub.deletion_requests for insert to hub_staff_rt
  with check (chapter_id = hub.chapter() and requested_via = 'staff_logged' and status = 'received'
              and hub.has_any_role(array['super_admin', 'president', 'coordinator']));

grant select on hub.audit_events to hub_staff_rt;
create policy audit_read on hub.audit_events for select to hub_staff_rt
  using (chapter_id = hub.chapter() and hub.has_any_role(array['super_admin', 'president']));

grant select on hub.backup_runs to hub_staff_rt;
grant insert on hub.backup_runs to hub_jobs_rt;
create policy backups_read on hub.backup_runs for select to hub_staff_rt
  using (chapter_id = hub.chapter() and hub.has_any_role(array['super_admin', 'president']));
create policy backups_jobs on hub.backup_runs for insert to hub_jobs_rt with check (chapter_id = hub.chapter());

-- deletion_tombstones: no runtime privileges at all (definer functions and backup tooling only).

-- ───────────── Backup role ─────────────

grant select on all tables in schema hub to hub_backup_ro;
grant select on all tables in schema hub_auth to hub_backup_ro;
