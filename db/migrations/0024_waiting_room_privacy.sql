-- 0024 — What people who aren't in a call can see, and how many can knock on a meeting link (from
-- Aakshat Hariharan's review of pull request 3, 2026-12-24).
--
-- • hub.call_me sends the list of people only to someone who has been let in. Before this, anyone
--   waiting, turned away or removed was sent the names of everyone in the call: their page never
--   showed them, but the reply held them. The backup link goes to people who are in or waiting
--   (the waiting page offers it), not to anyone turned away or removed.
-- • hub.call_news, the relay's quick check, leaves the same things out of its stamp for them, so it
--   doesn't change when someone comes or goes.
-- • hub.meeting_ask_to_join: a meeting link is shared with a group, so its limits now stop a flood
--   without a couple of people being able to use them up: 40 waiting at once (was 20) and 200 in ten
--   minutes (was 60). The site gives each network 10 tries per meeting in ten minutes (was 30; see
--   meetingAskToJoinAction), so filling a meeting takes many networks, not two.
--
-- Same names, arguments and results as before, so the site keeps working before and after this runs.

grant create on schema hub to hub_definer;
set role hub_definer;

create or replace function hub.call_me(p_call uuid, p_person uuid, p_secret_hash text)
returns table (state text, kind text, call_status text, backup_url text, people jsonb, locked boolean, call_kind text)
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  p hub.open_call_people := hub.call_person(p_call, p_person, p_secret_hash);
  c hub.open_calls;
begin
  select * into c from hub.open_calls where id = p_call;
  return query select p.state, p.kind, c.status,
    case when p.state in ('admitted', 'waiting') then c.backup_url end,
    case when p.state = 'admitted' then
      coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'kind', x.kind, 'state', x.state) order by x.joined_at)
                  from hub.open_call_people x
                 where x.call_id = p_call and x.last_seen_at > now() - interval '60 seconds'
                   and (x.state = 'admitted' or (x.state = 'waiting' and p.kind = 'team'))), '[]'::jsonb)
      else '[]'::jsonb end,
    c.locked, c.kind;
end;
$$;

create or replace function hub.call_news(p_call uuid, p_person uuid, p_secret_hash text, p_after bigint)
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
    md5(p.state || '|' || c.status || '|' || c.locked::text || '|' ||
        case when p.state in ('admitted', 'waiting') then coalesce(c.backup_url, '') else '' end || '|' ||
        case when p.state = 'admitted' then
          coalesce((select string_agg(x.id::text || x.state, ',' order by x.id) from hub.open_call_people x
                     where x.call_id = p_call and x.last_seen_at > now() - interval '60 seconds'
                       and (x.state = 'admitted' or (x.state = 'waiting' and p.kind = 'team'))), '')
          else '' end);
end;
$$;

create or replace function hub.meeting_ask_to_join(p_slug text, p_secret_hash text, p_name text) returns uuid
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
  if (select count(*) from hub.open_call_people where call_id = c.id and state = 'waiting' and last_seen_at > now() - interval '60 seconds') >= 40
     or (select count(*) from hub.open_call_people where call_id = c.id and joined_at > now() - interval '10 minutes') >= 200 then
    raise exception 'full: too many people are asking to join';
  end if;
  insert into hub.open_call_people (call_id, kind, name, secret_hash, state)
  values (c.id, 'guest', v_name, p_secret_hash, 'waiting')
  returning id into v_id;
  return v_id;
end;
$$;

reset role;
revoke create on schema hub from hub_definer;
