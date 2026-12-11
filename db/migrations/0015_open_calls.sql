-- 0015 — Interview calls with a waiting room (owner's decision, 2026-12-11).
--
-- A call belongs to one open interview request. The team starts it from /admin (each team function
-- checks the admin session, as in 0014) and joins straight in. The applicant opens a signed invite
-- link, asks to join, and waits until a team member admits or denies them. Browsers send audio and
-- video directly to each other (WebRTC); the Hub only relays short setup messages ("signals").
-- Nothing is recorded. Every person has a random secret (stored as a hash) that their browser sends
-- with each message, so the database itself refuses anyone who isn't in the call.
--
-- • A waiting applicant receives only "admitted", "denied" or "ended"; never the call's own signals.
-- • At most 4 admitted people. An ended call refuses everything.
-- • Signals are deleted a day after they were sent (hub.prune_call_signals, run by the job runner).

create table hub.open_calls (
  id          uuid primary key,
  chapter_id  uuid not null references hub.chapters(id),
  request_id  uuid not null references hub.open_requests(id) on delete cascade,
  invite_hash text not null unique,
  title       text not null check (length(title) between 1 and 120),
  backup_url  text check (backup_url is null or (backup_url ~ '^https://\S+$' and length(backup_url) <= 500)),
  status      text not null default 'open' check (status in ('open', 'ended')),
  created_at  timestamptz not null default now(),
  ended_at    timestamptz
);
create unique index open_calls_one_open_per_request on hub.open_calls (request_id) where status = 'open';

create table hub.open_call_people (
  id           uuid primary key default gen_random_uuid(),
  call_id      uuid not null references hub.open_calls(id) on delete cascade,
  kind         text not null check (kind in ('team', 'applicant')),
  name         text not null check (length(name) between 1 and 80),
  secret_hash  text not null unique,
  state        text not null check (state in ('waiting', 'admitted', 'denied', 'left')),
  -- Admitted people receive signals from this id on (nothing sent before they were let in).
  since_signal bigint not null default 0,
  joined_at    timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create index on hub.open_call_people (call_id);

create table hub.open_call_signals (
  id          bigint generated always as identity primary key,
  call_id     uuid not null references hub.open_calls(id) on delete cascade,
  from_person uuid references hub.open_call_people(id) on delete cascade, -- null: from the Hub itself
  to_person   uuid references hub.open_call_people(id) on delete cascade, -- null: everyone
  kind        text not null check (kind in ('join', 'offer', 'answer', 'candidate', 'leave', 'media', 'admitted', 'denied', 'ended')),
  payload     jsonb not null default '{}'::jsonb check (octet_length(payload::text) <= 20000),
  created_at  timestamptz not null default now()
);
create index on hub.open_call_signals (call_id, id);
create index on hub.open_call_signals (from_person, created_at);
create index on hub.open_call_signals (created_at);

do $$
declare t text;
begin
  foreach t in array array['open_calls', 'open_call_people', 'open_call_signals'] loop
    execute format('alter table hub.%I enable row level security', t);
    execute format('alter table hub.%I force row level security', t);
    execute format('grant all on hub.%I to hub_definer', t);
    execute format('grant select on hub.%I to hub_backup_ro', t);
  end loop;
end $$;

grant create on schema hub to hub_definer;
set role hub_definer;

/** The person, if p_secret_hash is theirs and they belong to p_call. Marks them as still here. */
create function hub.call_person(p_call uuid, p_person uuid, p_secret_hash text) returns hub.open_call_people
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  p hub.open_call_people;
begin
  update hub.open_call_people set last_seen_at = now()
   where id = p_person and call_id = p_call and secret_hash = p_secret_hash
   returning * into p;
  if not found then raise exception 'not_authorized'; end if;
  return p;
end;
$$;

create function hub.call_admitted_count(p_call uuid) returns integer
language sql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
  select count(*)::int from hub.open_call_people
   where call_id = p_call and state = 'admitted' and last_seen_at > now() - interval '60 seconds'
$$;

create function hub.admin_start_call(p_session text, p_request uuid, p_call uuid, p_invite_hash text, p_title text) returns uuid
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  v_id uuid;
begin
  if not hub.admin_session_ok(p_session) then raise exception 'not_authorized'; end if;
  if not exists (select 1 from hub.open_requests where id = p_request and chapter_id = hub.chapter()) then raise exception 'not_found'; end if;
  select id into v_id from hub.open_calls where request_id = p_request and status = 'open';
  if found then return v_id; end if;
  begin
    insert into hub.open_calls (id, chapter_id, request_id, invite_hash, title)
    values (p_call, hub.chapter(), p_request, p_invite_hash, left(trim(p_title), 120))
    returning id into v_id;
  exception when unique_violation then
    -- Started at the same moment from another browser: use that call.
    select id into v_id from hub.open_calls where request_id = p_request and status = 'open';
  end;
  return v_id;
end;
$$;

create function hub.admin_join_call(p_session text, p_call uuid, p_name text, p_secret_hash text) returns uuid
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
  if v_name = '' then raise exception 'validation: enter your name'; end if;
  if hub.call_admitted_count(p_call) >= 4 then raise exception 'full: this call is full'; end if;
  insert into hub.open_call_people (call_id, kind, name, secret_hash, state, since_signal)
  values (p_call, 'team', v_name, p_secret_hash, 'admitted',
          coalesce((select max(id) from hub.open_call_signals where call_id = p_call), 0) + 1)
  returning id into v_id;
  return v_id;
end;
$$;

/** For the applicant's link page: their own name and the call's status. Nothing for a wrong link. */
create function hub.call_invite_info(p_call uuid, p_invite_hash text) returns table (name text, status text)
language sql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
  select left(r.first_name || ' ' || left(r.last_name, 1) || '.', 80), c.status
    from hub.open_calls c join hub.open_requests r on r.id = c.request_id
   where c.id = p_call and c.chapter_id = hub.chapter() and c.invite_hash = p_invite_hash
$$;

create function hub.applicant_ask_to_join(p_call uuid, p_invite_hash text, p_secret_hash text) returns table (person uuid, name text)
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

create function hub.admin_admit(p_session text, p_call uuid, p_person uuid, p_admit boolean) returns void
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
  if not found or p.kind <> 'applicant' then raise exception 'not_found'; end if;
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

create function hub.admin_end_call(p_session text, p_call uuid) returns void
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
begin
  if not hub.admin_session_ok(p_session) then raise exception 'not_authorized'; end if;
  update hub.open_calls set status = 'ended', ended_at = now() where id = p_call and chapter_id = hub.chapter() and status = 'open';
  if found then
    insert into hub.open_call_signals (call_id, kind) values (p_call, 'ended');
  end if;
end;
$$;

create function hub.admin_set_backup(p_session text, p_call uuid, p_url text) returns void
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  v_url text := nullif(trim(coalesce(p_url, '')), '');
begin
  if not hub.admin_session_ok(p_session) then raise exception 'not_authorized'; end if;
  if v_url is not null and (v_url !~ '^https://\S+$' or length(v_url) > 500) then
    raise exception 'validation: enter a full link starting with https://';
  end if;
  update hub.open_calls set backup_url = v_url where id = p_call and chapter_id = hub.chapter();
end;
$$;

create function hub.admin_call_info(p_session text, p_call uuid)
returns table (id uuid, request_id uuid, title text, status text, backup_url text, applicant_name text, applicant_email text, created_at timestamptz)
language plpgsql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
begin
  if not hub.admin_session_ok(p_session) then raise exception 'not_authorized'; end if;
  return query
    select c.id, c.request_id, c.title, c.status, c.backup_url, r.first_name || ' ' || r.last_name, r.email, c.created_at
      from hub.open_calls c join hub.open_requests r on r.id = c.request_id
     where c.id = p_call and c.chapter_id = hub.chapter();
end;
$$;

/** Your own state, the call's, and who is here (team members also see who is waiting). */
create function hub.call_me(p_call uuid, p_person uuid, p_secret_hash text)
returns table (state text, kind text, call_status text, backup_url text, people jsonb)
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  p hub.open_call_people := hub.call_person(p_call, p_person, p_secret_hash);
  c hub.open_calls;
begin
  select * into c from hub.open_calls where id = p_call;
  return query select p.state, p.kind, c.status, c.backup_url,
    coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'kind', x.kind, 'state', x.state) order by x.joined_at)
                from hub.open_call_people x
               where x.call_id = p_call and x.last_seen_at > now() - interval '60 seconds'
                 and (x.state = 'admitted' or (x.state = 'waiting' and p.kind = 'team' and p.state = 'admitted'))), '[]'::jsonb);
end;
$$;

create function hub.call_send(p_call uuid, p_person uuid, p_secret_hash text, p_to uuid, p_kind text, p_payload jsonb) returns bigint
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  p hub.open_call_people := hub.call_person(p_call, p_person, p_secret_hash);
  v_id bigint;
begin
  if (select status from hub.open_calls where id = p_call) <> 'open' then raise exception 'ended: this call has ended'; end if;
  if p.state <> 'admitted' then raise exception 'not_authorized'; end if;
  if p_kind not in ('join', 'offer', 'answer', 'candidate', 'leave', 'media') then raise exception 'validation: unknown message'; end if;
  if p_to is not null and not exists (select 1 from hub.open_call_people where id = p_to and call_id = p_call) then raise exception 'not_found'; end if;
  if (select count(*) from hub.open_call_signals where from_person = p_person and created_at > now() - interval '10 minutes') >= 400 then
    raise exception 'rate_limited';
  end if;
  insert into hub.open_call_signals (call_id, from_person, to_person, kind, payload)
  values (p_call, p_person, p_to, p_kind, coalesce(p_payload, '{}'::jsonb))
  returning id into v_id;
  if p_kind = 'leave' then update hub.open_call_people set state = 'left' where id = p_person; end if;
  return v_id;
end;
$$;

create function hub.call_fetch(p_call uuid, p_person uuid, p_secret_hash text, p_after bigint)
returns table (id bigint, from_person uuid, kind text, payload jsonb)
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  p hub.open_call_people := hub.call_person(p_call, p_person, p_secret_hash);
begin
  if p.state = 'admitted' then
    return query
      select s.id, s.from_person, s.kind, s.payload from hub.open_call_signals s
       where s.call_id = p_call and s.id > p_after and s.id >= p.since_signal
         and s.from_person is distinct from p_person and (s.to_person is null or s.to_person = p_person)
       order by s.id limit 200;
  else
    -- Waiting, denied or gone: only whether they were let in, turned away, or the call ended.
    return query
      select s.id, s.from_person, s.kind, s.payload from hub.open_call_signals s
       where s.call_id = p_call and s.id > p_after and s.kind in ('admitted', 'denied', 'ended')
         and (s.to_person = p_person or (s.to_person is null and s.kind = 'ended'))
       order by s.id limit 200;
  end if;
end;
$$;

create function hub.prune_call_signals() returns integer
language sql security definer set search_path = pg_catalog, hub, pg_temp
as $$
  with gone as (delete from hub.open_call_signals where created_at < now() - interval '1 day' returning 1)
  select count(*)::int from gone
$$;

revoke execute on function
  hub.call_person(uuid, uuid, text), hub.call_admitted_count(uuid),
  hub.admin_start_call(text, uuid, uuid, text, text), hub.admin_join_call(text, uuid, text, text),
  hub.call_invite_info(uuid, text), hub.applicant_ask_to_join(uuid, text, text), hub.admin_admit(text, uuid, uuid, boolean), hub.admin_end_call(text, uuid),
  hub.admin_set_backup(text, uuid, text), hub.admin_call_info(text, uuid), hub.call_me(uuid, uuid, text),
  hub.call_send(uuid, uuid, text, uuid, text, jsonb), hub.call_fetch(uuid, uuid, text, bigint), hub.prune_call_signals()
from public;
grant execute on function
  hub.admin_start_call(text, uuid, uuid, text, text), hub.admin_join_call(text, uuid, text, text),
  hub.call_invite_info(uuid, text), hub.applicant_ask_to_join(uuid, text, text), hub.admin_admit(text, uuid, uuid, boolean), hub.admin_end_call(text, uuid),
  hub.admin_set_backup(text, uuid, text), hub.admin_call_info(text, uuid), hub.call_me(uuid, uuid, text),
  hub.call_send(uuid, uuid, text, uuid, text, jsonb), hub.call_fetch(uuid, uuid, text, bigint)
to hub_applicant_rt;
grant execute on function hub.prune_call_signals() to hub_jobs_rt;

reset role;
revoke create on schema hub from hub_definer;
