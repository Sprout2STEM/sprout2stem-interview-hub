-- 0023 — Sprout2STEM meeting links, a quicker call relay, the admin's call controls, and private
-- interview notes (owner's request, 2026-12-17: "a custom meeting link generator specialized for
-- Sprout2STEM… upgrade the meeting call systems with no extra cost… a lot more features").
--
-- • A meeting is a call with no request (kind 'meeting'), reached through a named link
--   (/m/<slug>). Anyone with the link types their name and knocks (as a 'guest'); an admin lets them
--   in. It stays open until an admin ends or deletes it. Up to 4 people at once, as every call.
-- • hub.call_news: the relay's cheap "anything new for me?" check, so a page can wait on the server
--   for news instead of asking every two seconds. It checks the person's secret but doesn't mark
--   them as seen (the full fetch does that).
-- • Admin controls: lock the room (new knocks are refused; people already in stay), remove someone
--   (they leave and their secret stops working), mute everyone (a 'mute' message to all but the
--   admin who asked; each page turns its own microphone off).
-- • Private interview notes: one per request and author name, typed during the call, shown on the
--   request page; deleted with the request.

alter table hub.open_calls alter column request_id drop not null;
alter table hub.open_calls
  add column kind text not null default 'interview' check (kind in ('interview', 'meeting')),
  add column slug text unique check (slug is null or slug ~ '^[a-z0-9-]{3,60}$'),
  add column agenda text check (agenda is null or length(agenda) <= 500),
  add column locked boolean not null default false;
alter table hub.open_calls add constraint open_calls_kind_shape
  check ((kind = 'interview' and request_id is not null and slug is null) or (kind = 'meeting' and request_id is null and slug is not null));

alter table hub.open_call_signals drop constraint open_call_signals_kind_check;
alter table hub.open_call_signals add constraint open_call_signals_kind_check
  check (kind in ('join', 'offer', 'answer', 'candidate', 'leave', 'media', 'admitted', 'denied', 'ended', 'chat', 'mute'));

create table hub.request_call_notes (
  id          uuid primary key default gen_random_uuid(),
  chapter_id  uuid not null references hub.chapters(id),
  request_id  uuid not null references hub.open_requests(id) on delete cascade,
  author      text not null check (length(author) between 1 and 80),
  body        text not null check (length(body) <= 20000),
  updated_at  timestamptz not null default now(),
  unique (request_id, author)
);
alter table hub.request_call_notes enable row level security;
alter table hub.request_call_notes force row level security;
grant all on hub.request_call_notes to hub_definer;
grant select on hub.request_call_notes to hub_backup_ro;

grant create on schema hub to hub_definer;
set role hub_definer;

-- ───────────── The relay's quick check ─────────────

create function hub.call_news(p_call uuid, p_person uuid, p_secret_hash text, p_after bigint)
returns table (latest bigint, stamp text)
language plpgsql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  p hub.open_call_people;
  c hub.open_calls;
begin
  select * into p from hub.open_call_people where id = p_person and call_id = p_call and secret_hash = p_secret_hash;
  if not found then raise exception 'not_authorized'; end if;
  select * into c from hub.open_calls where id = p_call;
  return query select
    coalesce((select max(s.id) from hub.open_call_signals s
               where s.call_id = p_call and s.id > p_after
                 and case when p.state = 'admitted'
                       then s.id >= p.since_signal and s.from_person is distinct from p_person and (s.to_person is null or s.to_person = p_person)
                       else s.kind in ('admitted', 'denied', 'ended') and (s.to_person = p_person or (s.to_person is null and s.kind = 'ended')) end),
             p_after),
    md5(p.state || '|' || c.status || '|' || c.locked::text || '|' || coalesce(c.backup_url, '') || '|' ||
        coalesce((select string_agg(x.id::text || x.state, ',' order by x.id) from hub.open_call_people x
                   where x.call_id = p_call and x.last_seen_at > now() - interval '60 seconds'
                     and (x.state = 'admitted' or (x.state = 'waiting' and p.kind = 'team' and p.state = 'admitted'))), ''));
end;
$$;

-- As in 0015, plus whether the room is locked and whether it's an interview or a meeting.
drop function hub.call_me(uuid, uuid, text);
create function hub.call_me(p_call uuid, p_person uuid, p_secret_hash text)
returns table (state text, kind text, call_status text, backup_url text, people jsonb, locked boolean, call_kind text)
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
                 and (x.state = 'admitted' or (x.state = 'waiting' and p.kind = 'team' and p.state = 'admitted'))), '[]'::jsonb),
    c.locked, c.kind;
end;
$$;

-- ───────────── The admin's call controls ─────────────

create function hub.admin_call_lock(p_session text, p_call uuid, p_locked boolean) returns void
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
begin
  if not hub.admin_session_ok(p_session) then raise exception 'not_authorized'; end if;
  update hub.open_calls set locked = coalesce(p_locked, false) where id = p_call and chapter_id = hub.chapter() and status = 'open';
  if not found then raise exception 'not_found'; end if;
end;
$$;

create function hub.admin_call_remove(p_session text, p_call uuid, p_person uuid) returns void
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  p hub.open_call_people;
begin
  if not hub.admin_session_ok(p_session) then raise exception 'not_authorized'; end if;
  if not exists (select 1 from hub.open_calls where id = p_call and chapter_id = hub.chapter()) then raise exception 'not_found'; end if;
  select * into p from hub.open_call_people where id = p_person and call_id = p_call for update;
  if not found then raise exception 'not_found'; end if;
  if p.state not in ('waiting', 'admitted') then return; end if;
  update hub.open_call_people set state = 'left' where id = p_person;
  if p.state = 'admitted' then
    insert into hub.open_call_signals (call_id, from_person, kind) values (p_call, p_person, 'leave');
  end if;
end;
$$;

create function hub.admin_call_mute_all(p_session text, p_call uuid, p_except uuid) returns void
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
begin
  if not hub.admin_session_ok(p_session) then raise exception 'not_authorized'; end if;
  if not exists (select 1 from hub.open_calls where id = p_call and chapter_id = hub.chapter() and status = 'open') then raise exception 'not_found'; end if;
  insert into hub.open_call_signals (call_id, kind, payload)
  values (p_call, 'mute', case when p_except is null then '{}'::jsonb else jsonb_build_object('except', p_except) end);
end;
$$;

-- ───────────── Knocking: a locked room turns new people away ─────────────

-- As in 0022, plus the lock, and only for interviews.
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
  if not found or c.kind <> 'interview' or c.invite_hash <> p_invite_hash then raise exception 'not_authorized'; end if;
  if c.status <> 'open' then raise exception 'ended: this call has ended'; end if;
  if c.starts_at is not null and now() < c.starts_at - interval '10 minutes' then
    raise exception 'too_early: your interview hasn''t started yet';
  end if;
  if hub.call_join_over(c.ends_at) then raise exception 'over: this interview''s time is over'; end if;
  if c.locked then raise exception 'locked: the room is locked'; end if;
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

-- As in 0022, plus the lock.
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
  if c.locked then raise exception 'locked: the room is locked'; end if;
  if v_name = '' then raise exception 'validation: enter your name'; end if;
  if (select count(*) from hub.open_call_people where call_id = p_call) >= 60 then raise exception 'full: this call is full'; end if;
  insert into hub.open_call_people (call_id, kind, name, secret_hash, state)
  values (p_call, 'guest', v_name, p_secret_hash, 'waiting')
  returning id into v_id;
  return v_id;
end;
$$;

-- ───────────── Meetings ─────────────

create function hub.admin_create_meeting(p_session text, p_call uuid, p_slug text, p_name text, p_agenda text, p_starts_at timestamptz) returns uuid
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  v_name text := left(trim(coalesce(p_name, '')), 80);
  v_agenda text := nullif(trim(coalesce(p_agenda, '')), '');
begin
  if not hub.admin_session_ok(p_session) then raise exception 'not_authorized'; end if;
  if v_name = '' then raise exception 'validation: give the meeting a name'; end if;
  if coalesce(p_slug, '') !~ '^[a-z0-9-]{3,60}$' then raise exception 'validation: that link can''t be used'; end if;
  if v_agenda is not null and length(v_agenda) > 500 then raise exception 'validation: the agenda can be up to 500 characters'; end if;
  begin
    insert into hub.open_calls (id, chapter_id, kind, slug, invite_hash, title, agenda, starts_at)
    values (p_call, hub.chapter(), 'meeting', p_slug, 'meeting:' || md5(random()::text || clock_timestamp()::text || p_call::text), v_name, v_agenda, p_starts_at);
  exception when unique_violation then
    raise exception 'conflict: that link is taken';
  end;
  return p_call;
end;
$$;

create function hub.admin_meetings(p_session text)
returns table (id uuid, slug text, title text, agenda text, starts_at timestamptz, status text, created_at timestamptz, in_call integer, waiting integer)
language plpgsql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
begin
  if not hub.admin_session_ok(p_session) then raise exception 'not_authorized'; end if;
  return query
    select c.id, c.slug, c.title, c.agenda, c.starts_at, c.status, c.created_at,
           (select count(*)::int from hub.open_call_people x where x.call_id = c.id and x.state = 'admitted' and x.last_seen_at > now() - interval '60 seconds'),
           (select count(*)::int from hub.open_call_people x where x.call_id = c.id and x.state = 'waiting' and x.last_seen_at > now() - interval '60 seconds')
      from hub.open_calls c
     where c.chapter_id = hub.chapter() and c.kind = 'meeting'
     order by c.status = 'ended', c.starts_at nulls last, c.created_at desc;
end;
$$;

create function hub.admin_delete_meeting(p_session text, p_call uuid) returns void
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
begin
  if not hub.admin_session_ok(p_session) then raise exception 'not_authorized'; end if;
  delete from hub.open_calls where id = p_call and chapter_id = hub.chapter() and kind = 'meeting';
end;
$$;

/** For the meeting link's page: its name, agenda, time and whether it's still open. Nothing for an unknown link. */
create function hub.meeting_info(p_slug text) returns table (id uuid, title text, agenda text, starts_at timestamptz, status text)
language sql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
  select c.id, c.title, c.agenda, c.starts_at, c.status from hub.open_calls c
   where c.slug = p_slug and c.kind = 'meeting' and c.chapter_id = hub.chapter()
$$;

create function hub.meeting_ask_to_join(p_slug text, p_secret_hash text, p_name text) returns uuid
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  c hub.open_calls;
  v_name text := left(trim(coalesce(p_name, '')), 80);
  v_id uuid;
begin
  select * into c from hub.open_calls where slug = p_slug and kind = 'meeting' and chapter_id = hub.chapter() for update;
  if not found then raise exception 'not_found'; end if;
  if c.status <> 'open' then raise exception 'ended: this meeting has ended'; end if;
  if c.locked then raise exception 'locked: the room is locked'; end if;
  if v_name = '' then raise exception 'validation: enter your name'; end if;
  if (select count(*) from hub.open_call_people where call_id = c.id and state = 'waiting' and last_seen_at > now() - interval '60 seconds') >= 20
     or (select count(*) from hub.open_call_people where call_id = c.id and joined_at > now() - interval '10 minutes') >= 60 then
    raise exception 'full: too many people are asking to join';
  end if;
  insert into hub.open_call_people (call_id, kind, name, secret_hash, state)
  values (c.id, 'guest', v_name, p_secret_hash, 'waiting')
  returning id into v_id;
  return v_id;
end;
$$;

-- As in 0015, for meetings too (no request): what kind of call it is, and its link.
drop function hub.admin_call_info(text, uuid);
create function hub.admin_call_info(p_session text, p_call uuid)
returns table (id uuid, request_id uuid, title text, status text, backup_url text, applicant_name text, applicant_email text, created_at timestamptz, kind text, slug text)
language plpgsql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
begin
  if not hub.admin_session_ok(p_session) then raise exception 'not_authorized'; end if;
  return query
    select c.id, c.request_id, c.title, c.status, c.backup_url, r.first_name || ' ' || r.last_name, r.email, c.created_at, c.kind, c.slug
      from hub.open_calls c left join hub.open_requests r on r.id = c.request_id
     where c.id = p_call and c.chapter_id = hub.chapter();
end;
$$;

-- ───────────── Private interview notes ─────────────

create function hub.admin_save_call_note(p_session text, p_request uuid, p_author text, p_body text) returns void
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  v_author text := left(trim(coalesce(p_author, '')), 80);
begin
  if not hub.admin_session_ok(p_session) then raise exception 'not_authorized'; end if;
  if v_author = '' then raise exception 'validation: your name is missing'; end if;
  if length(coalesce(p_body, '')) > 20000 then raise exception 'validation: notes can be up to 20,000 characters'; end if;
  if not exists (select 1 from hub.open_requests where id = p_request and chapter_id = hub.chapter()) then raise exception 'not_found'; end if;
  insert into hub.request_call_notes (chapter_id, request_id, author, body)
  values (hub.chapter(), p_request, v_author, coalesce(p_body, ''))
  on conflict (request_id, author) do update set body = excluded.body, updated_at = now();
end;
$$;

create function hub.admin_call_notes(p_session text, p_request uuid) returns table (author text, body text, updated_at timestamptz)
language plpgsql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
begin
  if not hub.admin_session_ok(p_session) then raise exception 'not_authorized'; end if;
  return query
    select n.author, n.body, n.updated_at from hub.request_call_notes n
     where n.request_id = p_request and n.chapter_id = hub.chapter() and n.body <> ''
     order by n.updated_at desc;
end;
$$;

revoke execute on function
  hub.call_news(uuid, uuid, text, bigint), hub.call_me(uuid, uuid, text),
  hub.admin_call_lock(text, uuid, boolean), hub.admin_call_remove(text, uuid, uuid), hub.admin_call_mute_all(text, uuid, uuid),
  hub.admin_create_meeting(text, uuid, text, text, text, timestamptz), hub.admin_meetings(text), hub.admin_delete_meeting(text, uuid),
  hub.meeting_info(text), hub.meeting_ask_to_join(text, text, text), hub.admin_call_info(text, uuid),
  hub.admin_save_call_note(text, uuid, text, text), hub.admin_call_notes(text, uuid)
from public;
grant execute on function
  hub.call_news(uuid, uuid, text, bigint), hub.call_me(uuid, uuid, text),
  hub.admin_call_lock(text, uuid, boolean), hub.admin_call_remove(text, uuid, uuid), hub.admin_call_mute_all(text, uuid, uuid),
  hub.admin_create_meeting(text, uuid, text, text, text, timestamptz), hub.admin_meetings(text), hub.admin_delete_meeting(text, uuid),
  hub.meeting_info(text), hub.meeting_ask_to_join(text, text, text), hub.admin_call_info(text, uuid),
  hub.admin_save_call_note(text, uuid, text, text), hub.admin_call_notes(text, uuid)
to hub_applicant_rt;

reset role;
revoke create on schema hub from hub_definer;
