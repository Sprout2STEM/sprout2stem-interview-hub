-- 0011 — Video calls inside the Hub.
--
-- Online interviews can run in the Hub itself. The browsers connect directly to each other (WebRTC);
-- the Hub only relays the short setup messages ("signals": who joined, connection offers and network
-- candidates) between the people allowed in that call. No audio or video passes through the Hub, and
-- nothing is recorded. Google Meet links stay available as a backup.
--
-- Who may be in a call: the interview's assigned interviewers while they are in its waiting room, and
-- the applicant once admitted (which needs two assigned interviewers present, or a logged override,
-- exactly as before: hub.admit_applicant). Signals are deleted a day after they were sent.

create table hub.call_signals (
  id           bigint generated always as identity primary key,
  chapter_id   uuid not null,
  interview_id uuid not null,
  from_user    uuid not null,
  to_user      uuid,
  kind         text not null check (kind in ('join', 'offer', 'answer', 'candidate', 'leave')),
  payload      jsonb not null default '{}'::jsonb check (octet_length(payload::text) <= 20000),
  created_at   timestamptz not null default now(),
  foreign key (chapter_id, interview_id) references hub.interviews(chapter_id, id) on delete cascade
);
create index on hub.call_signals (interview_id, id);
create index on hub.call_signals (created_at);

-- No direct access for the app's roles: everything goes through the functions below.
alter table hub.call_signals enable row level security;
alter table hub.call_signals force row level security;
grant select on hub.call_signals to hub_backup_ro;
grant all on hub.call_signals to hub_definer;

grant create on schema hub to hub_definer;
set role hub_definer;

/** True when the signed-in person may take part in this interview's call right now. */
create function hub.call_member(p_interview uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
  select exists (
           select 1 from hub.interviews i
           join hub.room_presence rp on rp.interview_id = i.id and rp.user_id = hub.uid()
           where i.id = p_interview and i.chapter_id = hub.chapter() and i.mode = 'online'
             and i.status in ('scheduled', 'in_progress')
             and hub.actor_kind() = 'staff' and hub.is_assigned(p_interview)
             and rp.role = 'interviewer' and rp.status = 'present' and rp.last_seen_at > now() - interval '2 minutes')
      or exists (
           select 1 from hub.interviews i
           join hub.applications a on a.id = i.application_id
           join hub.room_presence rp on rp.interview_id = i.id and rp.user_id = a.applicant_user_id
           where i.id = p_interview and i.chapter_id = hub.chapter() and i.mode = 'online'
             and i.status in ('scheduled', 'in_progress')
             and hub.actor_kind() = 'applicant' and a.applicant_user_id = hub.uid() and rp.status = 'admitted')
$$;

/** Sends one setup message to one person in the call (or to everyone when p_to is null). */
create function hub.call_send(p_interview uuid, p_to uuid, p_kind text, p_payload jsonb) returns bigint
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  v_id bigint;
  v_recent integer;
begin
  if not hub.call_member(p_interview) then raise exception 'not_authorized'; end if;
  if p_kind not in ('join', 'offer', 'answer', 'candidate', 'leave') then raise exception 'validation: kind'; end if;
  select count(*) into v_recent from hub.call_signals
   where interview_id = p_interview and from_user = hub.uid() and created_at > now() - interval '1 minute';
  if v_recent >= 400 then raise exception 'rate_limited'; end if;
  insert into hub.call_signals (chapter_id, interview_id, from_user, to_user, kind, payload)
  values (hub.chapter(), p_interview, hub.uid(), p_to, p_kind, coalesce(p_payload, '{}'::jsonb))
  returning id into v_id;
  -- Setup messages include network addresses; none are kept longer than a day.
  delete from hub.call_signals where created_at < now() - interval '1 day';
  return v_id;
end;
$$;

/** Messages for the signed-in person since p_after (their own messages are never returned). */
create function hub.call_fetch(p_interview uuid, p_after bigint)
returns table (id bigint, from_user uuid, kind text, payload jsonb)
language sql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
  select s.id, s.from_user, s.kind, s.payload from hub.call_signals s
  where hub.call_member(p_interview) and s.interview_id = p_interview and s.id > coalesce(p_after, 0)
    and s.from_user <> hub.uid() and (s.to_user is null or s.to_user = hub.uid())
    and s.created_at > now() - interval '3 hours'
  order by s.id
  limit 200
$$;

revoke execute on function hub.call_member(uuid), hub.call_send(uuid, uuid, text, jsonb), hub.call_fetch(uuid, bigint) from public;
grant execute on function hub.call_member(uuid), hub.call_send(uuid, uuid, text, jsonb), hub.call_fetch(uuid, bigint)
  to hub_applicant_rt, hub_staff_rt;

reset role;
revoke create on schema hub from hub_definer;
