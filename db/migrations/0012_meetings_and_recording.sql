-- 0012 — Start a meeting now, and record it with the applicant's consent.
--
-- • hub.start_meeting: the President or coordinator starts an online interview with an applicant right
--   away, with themselves as the interviewer. No slot or booking is needed. It uses the normal interview
--   record, so the waiting room, the video call, scorecards and the applicant's portal all work as before.
-- • Recording happens in the host's browser and the file is saved on the host's computer; nothing is
--   uploaded to the Hub. It may start only after the applicant has agreed (hub.consent_to_recording,
--   kept as a consent record), and everyone in the call is told while it runs (a 'state' call message
--   only the interview's staff may send, refused while the applicant hasn't agreed).

alter table hub.consent_records drop constraint consent_records_kind_check;
alter table hub.consent_records add constraint consent_records_kind_check
  check (kind in ('privacy_notice', 'guardian_ack', 'staff_confidentiality', 'interview_recording'));

alter table hub.call_signals drop constraint call_signals_kind_check;
alter table hub.call_signals add constraint call_signals_kind_check
  check (kind in ('join', 'offer', 'answer', 'candidate', 'leave', 'state'));

grant create on schema hub to hub_definer;
set role hub_definer;

/** Starts (or reopens) an online interview with this applicant now, with the caller as the interviewer. */
create function hub.start_meeting(p_app uuid, p_minutes integer default 40) returns uuid
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  a hub.applications;
  t hub.tracks;
  v_interview uuid;
  v_me uuid := hub.my_staff_id();
begin
  if not hub.has_any_role(array['president', 'coordinator']) or v_me is null then raise exception 'not_authorized'; end if;
  if p_minutes is null or p_minutes < 10 or p_minutes > 120 then raise exception 'validation: length'; end if;
  select * into a from hub.applications where id = p_app and chapter_id = hub.chapter() for update;
  if not found then raise exception 'not_found'; end if;
  if a.status <> 'submitted' then raise exception 'invalid_state: not_submitted'; end if;
  if hub.is_conflicted(p_app) then raise exception 'conflict_of_interest'; end if;

  -- One live interview per application: starting again reopens it.
  select id into v_interview from hub.interviews
   where application_id = p_app and status in ('scheduled', 'in_progress') order by starts_at limit 1;
  if v_interview is not null then
    if not exists (select 1 from hub.interview_assignments where interview_id = v_interview and staff_member_id = v_me) then
      insert into hub.interview_assignments (chapter_id, interview_id, staff_member_id, role, assigned_by)
      values (a.chapter_id, v_interview, v_me, 'panelist', hub.uid());
    end if;
    update hub.interviews set mode = 'online', starts_at = least(starts_at, now()),
                              ends_at = greatest(ends_at, now() + make_interval(mins => p_minutes)), updated_at = now()
     where id = v_interview;
    perform hub.audit('meeting.reopened', 'interview', v_interview::text);
    return v_interview;
  end if;

  select * into t from hub.tracks where id = hub.lead_track(p_app);
  if not found then raise exception 'invalid_state: no_department'; end if;
  if a.stage <> 'interview' then perform hub.set_stage(p_app, 'interview', 'Interview meeting started'); end if;

  insert into hub.interviews (chapter_id, cycle_id, application_id, track_id, starts_at, ends_at, mode, kit_id, rubric_id)
  values (a.chapter_id, a.cycle_id, p_app, t.id, now(), now() + make_interval(mins => p_minutes), 'online', t.kit_id, t.rubric_id)
  returning id into v_interview;
  insert into hub.interview_assignments (chapter_id, interview_id, staff_member_id, role, assigned_by)
  values (a.chapter_id, v_interview, v_me, 'lead', hub.uid());
  update hub.interview_requests set status = 'approved', decided_by = hub.uid(), decided_at = now(), updated_at = now()
   where application_id = p_app and status = 'pending';

  perform hub.notify(a.applicant_user_id, 'interview.meeting', 'Your interview is starting',
                     'Your interviewer is ready. Open your interview page to join.', '/portal/interview');
  perform hub.audit('meeting.started', 'interview', v_interview::text, jsonb_build_object('application', p_app));
  return v_interview;
end;
$$;

/** The applicant agrees to this interview being recorded (kept as a consent record). */
create function hub.consent_to_recording(p_interview uuid) returns void
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  v_app hub.applications;
begin
  if hub.actor_kind() <> 'applicant' then raise exception 'not_authorized'; end if;
  select a.* into v_app from hub.interviews i join hub.applications a on a.id = i.application_id
   where i.id = p_interview and a.applicant_user_id = hub.uid();
  if not found then raise exception 'not_found'; end if;
  if exists (select 1 from hub.consent_records where user_id = hub.uid() and kind = 'interview_recording'
               and notice_version = 'interview:' || p_interview and revoked_at is null) then
    return;
  end if;
  insert into hub.consent_records (chapter_id, user_id, kind, notice_version, meta)
  values (v_app.chapter_id, hub.uid(), 'interview_recording', 'interview:' || p_interview, jsonb_build_object('interview', p_interview));
  perform hub.audit('meeting.recording_consented', 'interview', p_interview::text);
end;
$$;

/** True when the interview's applicant has agreed to recording. For the applicant and the interview's staff. */
create function hub.recording_consented(p_interview uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
  select exists (
    select 1 from hub.interviews i join hub.applications a on a.id = i.application_id
    join hub.consent_records cr on cr.user_id = a.applicant_user_id and cr.kind = 'interview_recording'
     and cr.notice_version = 'interview:' || i.id and cr.revoked_at is null
    where i.id = p_interview
      and (a.applicant_user_id = hub.uid() or (i.chapter_id = hub.chapter() and (hub.is_assigned(p_interview)
           or hub.has_any_role(array['president', 'coordinator'])))))
$$;

/** As in 0011, plus 'state' messages (recording on/off), which only the interview's staff may send. */
create or replace function hub.call_send(p_interview uuid, p_to uuid, p_kind text, p_payload jsonb) returns bigint
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  v_id bigint;
  v_recent integer;
begin
  if not hub.call_member(p_interview) then raise exception 'not_authorized'; end if;
  if p_kind not in ('join', 'offer', 'answer', 'candidate', 'leave', 'state') then raise exception 'validation: kind'; end if;
  if p_kind = 'state' then
    if hub.actor_kind() <> 'staff' then raise exception 'not_authorized'; end if;
    if coalesce((p_payload ->> 'recording')::boolean, false) and not hub.recording_consented(p_interview) then
      raise exception 'invalid_state: recording_needs_consent';
    end if;
  end if;
  select count(*) into v_recent from hub.call_signals
   where interview_id = p_interview and from_user = hub.uid() and created_at > now() - interval '1 minute';
  if v_recent >= 400 then raise exception 'rate_limited'; end if;
  insert into hub.call_signals (chapter_id, interview_id, from_user, to_user, kind, payload)
  values (hub.chapter(), p_interview, hub.uid(), p_to, p_kind, coalesce(p_payload, '{}'::jsonb))
  returning id into v_id;
  if p_kind = 'state' then
    perform hub.audit(case when coalesce((p_payload ->> 'recording')::boolean, false) then 'meeting.recording_started' else 'meeting.recording_stopped' end,
                      'interview', p_interview::text);
  end if;
  delete from hub.call_signals where created_at < now() - interval '1 day';
  return v_id;
end;
$$;

revoke execute on function hub.start_meeting(uuid, integer), hub.consent_to_recording(uuid), hub.recording_consented(uuid) from public;
grant execute on function hub.start_meeting(uuid, integer) to hub_staff_rt;
grant execute on function hub.consent_to_recording(uuid) to hub_applicant_rt;
grant execute on function hub.recording_consented(uuid) to hub_applicant_rt, hub_staff_rt;

reset role;
revoke create on schema hub from hub_definer;
