-- 0020 — Team links for interview calls (owner's request, 2026-12-12; "Knock first").
--
-- Inside a call, an admin can make a team link to send to other department members (the VP, say).
-- Whoever opens it types their name and asks to join as an invited person ('guest'); they always
-- wait until an admin-signed-in team member admits them, because a forwarded link must not put a
-- stranger in a call with a student. Invited people get the call only: no admitting, no ending,
-- and (as before, call_me shows the waiting list only to 'team') no view of who is waiting.
--
-- • One team link per call. Making a new one (version + 1) replaces the old at once; two admins
--   pressing at the same moment can't both win. The link stops when the call ends.
-- • Like the applicant's link, the key is derived by the app; the database keeps only its hash.

alter table hub.open_calls
  add column team_invite_hash text unique,
  add column team_link_version integer not null default 0 check (team_link_version >= 0);

alter table hub.open_call_people drop constraint open_call_people_kind_check;
alter table hub.open_call_people add constraint open_call_people_kind_check check (kind in ('team', 'applicant', 'guest'));

grant create on schema hub to hub_definer;
set role hub_definer;

create function hub.admin_team_link_version(p_session text, p_call uuid) returns integer
language plpgsql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  v integer;
begin
  if not hub.admin_session_ok(p_session) then raise exception 'not_authorized'; end if;
  select team_link_version into v from hub.open_calls where id = p_call and chapter_id = hub.chapter();
  if not found then raise exception 'not_found'; end if;
  return v;
end;
$$;

create function hub.admin_new_team_link(p_session text, p_call uuid, p_version integer, p_hash text) returns void
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  c hub.open_calls;
begin
  if not hub.admin_session_ok(p_session) then raise exception 'not_authorized'; end if;
  select * into c from hub.open_calls where id = p_call and chapter_id = hub.chapter() for update;
  if not found then raise exception 'not_found'; end if;
  if c.status <> 'open' then raise exception 'ended: this call has ended'; end if;
  if p_version <> c.team_link_version + 1 then raise exception 'conflict: someone just made a new link, try again'; end if;
  if coalesce(length(p_hash), 0) < 20 then raise exception 'validation: bad link'; end if;
  update hub.open_calls set team_link_version = p_version, team_invite_hash = p_hash where id = p_call;
end;
$$;

/** For the team link page: the call's title and whether it's open. Nothing for a wrong or replaced link. */
create function hub.team_invite_info(p_call uuid, p_hash text) returns table (title text, status text)
language sql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
  select c.title, c.status from hub.open_calls c
   where c.id = p_call and c.chapter_id = hub.chapter() and c.team_invite_hash = p_hash
$$;

create function hub.team_ask_to_join(p_call uuid, p_hash text, p_secret_hash text, p_name text) returns uuid
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  c hub.open_calls;
  v_name text := left(trim(coalesce(p_name, '')), 80);
  v_id uuid;
begin
  select * into c from hub.open_calls where id = p_call and chapter_id = hub.chapter() for update;
  if not found or c.team_invite_hash is null or c.team_invite_hash <> p_hash then raise exception 'not_authorized'; end if;
  if c.status <> 'open' then raise exception 'ended: this call has ended'; end if;
  if v_name = '' then raise exception 'validation: enter your name'; end if;
  if (select count(*) from hub.open_call_people where call_id = p_call) >= 60 then raise exception 'full: this call is full'; end if;
  insert into hub.open_call_people (call_id, kind, name, secret_hash, state)
  values (p_call, 'guest', v_name, p_secret_hash, 'waiting')
  returning id into v_id;
  return v_id;
end;
$$;

-- As in 0015, now also for invited team members.
create or replace function hub.admin_admit(p_session text, p_call uuid, p_person uuid, p_admit boolean) returns void
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  c hub.open_calls;
  p hub.open_call_people;
  v_signal bigint;
begin
  if not hub.admin_session_ok(p_session) then raise exception 'not_authorized'; end if;
  select * into c from hub.open_calls where id = p_call and chapter_id = hub.chapter() for update;
  if not found then raise exception 'not_found'; end if;
  if c.status <> 'open' then raise exception 'ended: this call has ended'; end if;
  select * into p from hub.open_call_people where id = p_person and call_id = p_call for update;
  if not found or p.kind not in ('applicant', 'guest') then raise exception 'not_found'; end if;
  if p.state <> 'waiting' then return; end if; -- already answered (for example by another team member)
  if p_admit then
    if hub.call_admitted_count(p_call) >= 4 then raise exception 'full: this call is full'; end if;
    insert into hub.open_call_signals (call_id, to_person, kind) values (p_call, p_person, 'admitted') returning id into v_signal;
    update hub.open_call_people set state = 'admitted', since_signal = v_signal where id = p_person;
  else
    insert into hub.open_call_signals (call_id, to_person, kind) values (p_call, p_person, 'denied');
    update hub.open_call_people set state = 'denied' where id = p_person;
  end if;
end;
$$;

revoke execute on function
  hub.admin_team_link_version(text, uuid), hub.admin_new_team_link(text, uuid, integer, text),
  hub.team_invite_info(uuid, text), hub.team_ask_to_join(uuid, text, text, text)
from public;
grant execute on function
  hub.admin_team_link_version(text, uuid), hub.admin_new_team_link(text, uuid, integer, text),
  hub.team_invite_info(uuid, text), hub.team_ask_to_join(uuid, text, text, text)
to hub_applicant_rt;

reset role;
revoke create on schema hub from hub_definer;
