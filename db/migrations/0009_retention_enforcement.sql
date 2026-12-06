-- 0009 — Retention enforcement, off until an adult adviser approves.
-- Until now the Hub only reported what each retention rule would delete. This adds the deletion
-- itself, with two locks:
--   1. A rule can be switched from report-only to active only after the adult adviser's approval
--      is recorded (Organization → Privacy and launch), and only by a Super Admin with a reference
--      to the adviser's review (existing check constraint and column grants).
--   2. hub.enforce_retention() runs only from the job runner, re-checks the approval, and touches
--      only rules that are active. Each run is written to the activity log with counts.

grant create on schema hub to hub_definer;
set role hub_definer;

create function hub.adviser_approved(p_chapter uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
  select coalesce((select (value ->> 'approved')::boolean from hub.platform_settings
                   where chapter_id = p_chapter and key = 'adviser_launch_approval'), false)
$$;

create function hub.trg_retention_activation() returns trigger
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
begin
  if new.mode = 'active' and old.mode is distinct from 'active' then
    if not hub.adviser_approved(new.chapter_id) then
      raise exception 'Record the adult adviser''s approval before turning on automatic deletion.' using errcode = '42501';
    end if;
    new.activated_by := hub.uid();
    new.activated_at := now();
  elsif new.mode = 'report_only' then
    new.activated_by := null;
    new.activated_at := null;
  end if;
  return new;
end;
$$;

create function hub.enforce_retention() returns jsonb
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  p record;
  v_n bigint;
  v_m bigint;
  v_cutoff timestamptz;
  v_out jsonb := '[]'::jsonb;
begin
  if hub.actor_kind() <> 'system' or hub.chapter() is null then
    raise exception 'Retention runs only from the job runner.' using errcode = '42501';
  end if;
  if not hub.adviser_approved(hub.chapter()) then
    return v_out; -- nothing is deleted until the adviser's approval is recorded
  end if;
  for p in select * from hub.retention_policies where chapter_id = hub.chapter() and mode = 'active' order by data_class loop
    v_cutoff := now() - make_interval(days => p.keep_days);
    v_n := 0;
    if p.data_class = 'unsubmitted_drafts' then
      -- Counted from the application deadline, never while the cycle is still accepting applications.
      delete from hub.applications a using hub.cycles c
       where c.id = a.cycle_id and a.chapter_id = hub.chapter() and a.status = 'draft' and c.closes_at < v_cutoff;
      get diagnostics v_n = row_count;
    elsif p.data_class = 'private_notes' then
      delete from hub.interview_notes n using hub.interviews i, hub.decisions d
       where n.interview_id = i.id and d.application_id = i.application_id and n.chapter_id = hub.chapter()
         and n.visibility = 'private' and d.released_at < v_cutoff;
      get diagnostics v_n = row_count;
    elsif p.data_class = 'declined_evaluations' then
      -- The whole application goes (answers, interviews, scorecards, notes, the decision). The
      -- applicant's account stays so they can apply again.
      delete from hub.applications a using hub.decisions d
       where d.application_id = a.id and a.chapter_id = hub.chapter() and d.outcome = 'decline' and d.released_at < v_cutoff;
      get diagnostics v_n = row_count;
    elsif p.data_class = 'operational_logs' then
      delete from hub.attendance_events where chapter_id = hub.chapter() and created_at < v_cutoff;
      get diagnostics v_n = row_count;
      delete from hub.device_checks where chapter_id = hub.chapter() and created_at < v_cutoff;
      get diagnostics v_m = row_count;
      v_n := v_n + v_m;
      -- Messages still waiting to be sent are never removed.
      delete from hub.outbound_emails where chapter_id = hub.chapter() and created_at < v_cutoff
        and status in ('sent', 'manually_sent', 'failed', 'cancelled');
      get diagnostics v_m = row_count;
      v_n := v_n + v_m;
    elsif p.data_class = 'audit_log' then
      delete from hub.audit_events where chapter_id = hub.chapter() and created_at < v_cutoff;
      get diagnostics v_n = row_count;
    end if;
    v_out := v_out || jsonb_build_object('data_class', p.data_class, 'keep_days', p.keep_days, 'deleted', v_n);
  end loop;
  if jsonb_array_length(v_out) > 0 then
    perform hub.audit('retention.enforced', 'chapter', hub.chapter()::text, jsonb_build_object('results', v_out));
  end if;
  return v_out;
end;
$$;

-- The report counts unsubmitted drafts the same way enforcement deletes them: from the deadline.
create or replace function hub.retention_report() returns jsonb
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
      when 'unsubmitted_drafts' then (select count(*) from hub.applications a join hub.cycles c on c.id = a.cycle_id
                                       where a.chapter_id = hub.chapter() and a.status = 'draft'
                                         and c.closes_at < now() - make_interval(days => p.keep_days))
      when 'private_notes' then (select count(*) from hub.interview_notes n join hub.interviews i on i.id = n.interview_id
                                 join hub.decisions d on d.application_id = i.application_id
                                 where n.chapter_id = hub.chapter() and n.visibility = 'private' and d.released_at < now() - make_interval(days => p.keep_days))
      when 'declined_evaluations' then (select count(*) from hub.decisions d where d.chapter_id = hub.chapter() and d.outcome = 'decline'
                                        and d.released_at < now() - make_interval(days => p.keep_days))
      when 'operational_logs' then (select count(*) from hub.attendance_events where chapter_id = hub.chapter() and created_at < now() - make_interval(days => p.keep_days))
                                 + (select count(*) from hub.device_checks where chapter_id = hub.chapter() and created_at < now() - make_interval(days => p.keep_days))
                                 + (select count(*) from hub.outbound_emails where chapter_id = hub.chapter() and created_at < now() - make_interval(days => p.keep_days)
                                      and status in ('sent', 'manually_sent', 'failed', 'cancelled'))
      when 'audit_log' then (select count(*) from hub.audit_events where chapter_id = hub.chapter() and created_at < now() - make_interval(days => p.keep_days))
      else 0 end;
    v_findings := v_findings || jsonb_build_object('data_class', p.data_class, 'keep_days', p.keep_days, 'mode', p.mode,
                                                   'would_delete', v_count);
  end loop;
  insert into hub.retention_reports (chapter_id, findings) values (hub.chapter(), v_findings);
  return v_findings;
end;
$$;

revoke execute on function hub.adviser_approved(uuid), hub.trg_retention_activation(), hub.enforce_retention() from public;
grant execute on function hub.trg_retention_activation() to hub_owner;
grant execute on function hub.enforce_retention() to hub_jobs_rt;

reset role;
revoke create on schema hub from hub_definer;

set role hub_owner;
create trigger retention_activation before update on hub.retention_policies
  for each row execute function hub.trg_retention_activation();
reset role;
