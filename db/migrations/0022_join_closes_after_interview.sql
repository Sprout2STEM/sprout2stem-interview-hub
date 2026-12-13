-- 0022 — Joining closes after a booked interview's time (owner's request, 2026-12-13).
--
-- A call's link opens 10 minutes before its booked start (0016); now joining also closes 10
-- minutes after its booked end, for everyone: the applicant's link, the team link (0020) and the
-- admin's own join. People already in the call can finish. A call started without a booked time
-- (open_calls.ends_at is null) never closes this way.

grant create on schema hub to hub_definer;
set role hub_definer;

create function hub.call_join_over(p_ends_at timestamptz) returns boolean
language sql stable set search_path = pg_catalog, hub, pg_temp
as $$ select p_ends_at is not null and now() > p_ends_at + interval '10 minutes' $$;

-- As in 0016, plus the closing time.
create or replace function hub.applicant_ask_to_join(p_call uuid, p_invite_hash text, p_secret_hash text) returns table (person uuid, name text)
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  c hub.open_calls;
  r hub.open_requests;
  old record;
  v_name text;
  v_id uuid;
begin
  select * into c from hub.open_calls where id = p_call and chapter_id = hub.chapter() for update;
  if not found or c.invite_hash <> p_invite_hash then raise exception 'not_authorized'; end if;
  if c.status <> 'open' then raise exception 'ended: this call has ended'; end if;
  if c.starts_at is not null and now() < c.starts_at - interval '10 minutes' then
    raise exception 'too_early: your interview hasn''t started yet';
  end if;
  if hub.call_join_over(c.ends_at) then raise exception 'over: this interview''s time is over'; end if;
  if (select count(*) from hub.open_call_people where call_id = p_call) >= 60 then raise exception 'full: this call is full'; end if;
  -- Asking again (a reload, another device) replaces the applicant's earlier place in the call.
  for old in select id, state from hub.open_call_people where call_id = p_call and kind = 'applicant' and state in ('waiting', 'admitted') loop
    update hub.open_call_people set state = 'left' where id = old.id;
    if old.state = 'admitted' then
      insert into hub.open_call_signals (call_id, from_person, kind) values (p_call, old.id, 'leave');
    end if;
  end loop;
  select * into r from hub.open_requests where id = c.request_id;
  v_name := left(r.first_name || ' ' || left(r.last_name, 1) || '.', 80);
  insert into hub.open_call_people (call_id, kind, name, secret_hash, state)
  values (p_call, 'applicant', v_name, p_secret_hash, 'waiting')
  returning id into v_id;
  return query select v_id, v_name;
end;
$$;

-- As in 0020, plus the closing time.
create or replace function hub.team_ask_to_join(p_call uuid, p_hash text, p_secret_hash text, p_name text) returns uuid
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
  if hub.call_join_over(c.ends_at) then raise exception 'over: this interview''s time is over'; end if;
  if v_name = '' then raise exception 'validation: enter your name'; end if;
  if (select count(*) from hub.open_call_people where call_id = p_call) >= 60 then raise exception 'full: this call is full'; end if;
  insert into hub.open_call_people (call_id, kind, name, secret_hash, state)
  values (p_call, 'guest', v_name, p_secret_hash, 'waiting')
  returning id into v_id;
  return v_id;
end;
$$;

-- As in 0015, plus the closing time.
create or replace function hub.admin_join_call(p_session text, p_call uuid, p_name text, p_secret_hash text) returns uuid
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  c hub.open_calls;
  v_id uuid;
  v_name text := left(trim(coalesce(p_name, '')), 80);
begin
  if not hub.admin_session_ok(p_session) then raise exception 'not_authorized'; end if;
  select * into c from hub.open_calls where id = p_call and chapter_id = hub.chapter() for update;
  if not found then raise exception 'not_found'; end if;
  if c.status <> 'open' then raise exception 'ended: this call has ended'; end if;
  if hub.call_join_over(c.ends_at) then raise exception 'over: this interview''s time is over'; end if;
  if v_name = '' then raise exception 'validation: enter your name'; end if;
  if hub.call_admitted_count(p_call) >= 4 then raise exception 'full: this call is full'; end if;
  insert into hub.open_call_people (call_id, kind, name, secret_hash, state, since_signal)
  values (p_call, 'team', v_name, p_secret_hash, 'admitted',
          coalesce((select max(id) from hub.open_call_signals where call_id = p_call), 0) + 1)
  returning id into v_id;
  return v_id;
end;
$$;

-- The team link page also learns when the interview ends, so it can say joining has closed.
drop function hub.team_invite_info(uuid, text);
create function hub.team_invite_info(p_call uuid, p_hash text) returns table (title text, status text, ends_at timestamptz)
language sql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
  select c.title, c.status, c.ends_at from hub.open_calls c
   where c.id = p_call and c.chapter_id = hub.chapter() and c.team_invite_hash = p_hash
$$;

revoke execute on function hub.call_join_over(timestamptz), hub.team_invite_info(uuid, text) from public;
grant execute on function hub.team_invite_info(uuid, text) to hub_applicant_rt;

reset role;
revoke create on schema hub from hub_definer;
