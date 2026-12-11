-- 0016 — Interview booking: applicants pick a time (owner's decision, 2026-12-11).
--
-- • The team adds open interview times (hub.booking_slots; hub.interview_slots is the old staff hub's) in the chapter's time zone.
-- • Right after sending a request, the applicant books one on their booking page. The page's link
--   carries a key; the request stores only its hash (booking_hash), and every booking function checks it.
-- • Booking sets the time on the request's interview call (creating the call if needed). The call's
--   link refuses "Ask to join" until 10 minutes before the start.
-- • Changing or cancelling is allowed until 2 hours before. Cancelling ends the call (a new booking
--   gives a new link). The job runner sends reminders about an hour before (once).

alter table hub.open_requests add column booking_hash text;
alter table hub.open_calls add column starts_at timestamptz, add column ends_at timestamptz;

create table hub.booking_slots (
  id          uuid primary key default gen_random_uuid(),
  chapter_id  uuid not null references hub.chapters(id),
  starts_at   timestamptz not null,
  ends_at     timestamptz not null check (ends_at > starts_at),
  request_id  uuid unique references hub.open_requests(id) on delete set null,
  booked_at   timestamptz,
  reminded_at timestamptz,
  created_at  timestamptz not null default now()
);
create index on hub.booking_slots (chapter_id, starts_at);

alter table hub.booking_slots enable row level security;
alter table hub.booking_slots force row level security;
grant all on hub.booking_slots to hub_definer;
grant select on hub.booking_slots to hub_backup_ro;

grant create on schema hub to hub_definer;
set role hub_definer;

-- ───────────── Team ─────────────

/** Adds a block of times ("Mon 4:00–6:00 PM, 30 minutes") in the chapter's time zone, skipping overlaps and past times. */
create function hub.admin_add_slots(p_session text, p_date date, p_from time, p_to time, p_minutes integer)
returns table (added integer, skipped integer)
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  v_tz text := (select timezone from hub.chapters where id = hub.chapter());
  v_start timestamptz;
  v_end timestamptz;
  v_added integer := 0;
  v_skipped integer := 0;
  i integer := 0;
begin
  if not hub.admin_session_ok(p_session) then raise exception 'not_authorized'; end if;
  if p_minutes not in (15, 20, 30, 45, 60) then raise exception 'validation: choose a length of 15, 20, 30, 45 or 60 minutes'; end if;
  if p_to <= p_from then raise exception 'validation: the end time must be after the start time'; end if;
  if p_date > current_date + 180 then raise exception 'validation: add times up to six months ahead'; end if;
  lock table hub.booking_slots in share row exclusive mode;
  loop
    v_start := ((p_date + p_from) + make_interval(mins => i * p_minutes)) at time zone v_tz;
    v_end := v_start + make_interval(mins => p_minutes);
    exit when v_end > (p_date + p_to) at time zone v_tz or i >= 48;
    if v_start <= now() or exists (
      select 1 from hub.booking_slots s
       where s.chapter_id = hub.chapter() and tstzrange(s.starts_at, s.ends_at) && tstzrange(v_start, v_end)
    ) then
      v_skipped := v_skipped + 1;
    else
      insert into hub.booking_slots (chapter_id, starts_at, ends_at) values (hub.chapter(), v_start, v_end);
      v_added := v_added + 1;
    end if;
    i := i + 1;
  end loop;
  return query select v_added, v_skipped;
end;
$$;

create function hub.admin_list_slots(p_session text)
returns table (id uuid, starts_at timestamptz, ends_at timestamptz, request_id uuid, applicant_name text)
language plpgsql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
begin
  if not hub.admin_session_ok(p_session) then raise exception 'not_authorized'; end if;
  return query
    select s.id, s.starts_at, s.ends_at, s.request_id, r.first_name || ' ' || left(r.last_name, 1) || '.'
      from hub.booking_slots s left join hub.open_requests r on r.id = s.request_id
     where s.chapter_id = hub.chapter() and s.ends_at > now()
     order by s.starts_at
     limit 500;
end;
$$;

create function hub.admin_remove_slot(p_session text, p_slot uuid) returns void
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
begin
  if not hub.admin_session_ok(p_session) then raise exception 'not_authorized'; end if;
  if exists (select 1 from hub.booking_slots where id = p_slot and request_id is not null) then
    raise exception 'booked: cancel the booking first';
  end if;
  delete from hub.booking_slots where id = p_slot and chapter_id = hub.chapter();
end;
$$;

/** Ends the request's scheduled call (its link stops working); a new booking makes a new one. */
create function hub.end_scheduled_call(p_request uuid) returns void
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  v_call uuid;
begin
  update hub.open_calls set status = 'ended', ended_at = now()
   where request_id = p_request and status = 'open' and starts_at is not null
   returning id into v_call;
  if v_call is not null then
    insert into hub.open_call_signals (call_id, kind) values (v_call, 'ended');
  end if;
end;
$$;

create function hub.admin_cancel_booking(p_session text, p_slot uuid)
returns table (request_id uuid, email text, first_name text, starts_at timestamptz)
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
#variable_conflict use_column
declare
  sl hub.booking_slots;
  r hub.open_requests;
begin
  if not hub.admin_session_ok(p_session) then raise exception 'not_authorized'; end if;
  select * into sl from hub.booking_slots where id = p_slot and chapter_id = hub.chapter() for update;
  if not found or sl.request_id is null then return; end if;
  select * into r from hub.open_requests where id = sl.request_id;
  update hub.booking_slots set request_id = null, booked_at = null, reminded_at = null where id = sl.id;
  perform hub.end_scheduled_call(r.id);
  return query select r.id, r.email, r.first_name, sl.starts_at;
end;
$$;

create function hub.admin_request_booking(p_session text, p_request uuid)
returns table (slot_id uuid, starts_at timestamptz, ends_at timestamptz, call_id uuid, call_status text, has_booking_link boolean)
language plpgsql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
begin
  if not hub.admin_session_ok(p_session) then raise exception 'not_authorized'; end if;
  return query
    select s.id, s.starts_at, s.ends_at, c.id, c.status, r.booking_hash is not null
      from hub.open_requests r
      left join hub.booking_slots s on s.request_id = r.id
      left join hub.open_calls c on c.request_id = r.id and c.status = 'open'
     where r.id = p_request and r.chapter_id = hub.chapter();
end;
$$;

create function hub.admin_booking_times(p_session text) returns table (request_id uuid, starts_at timestamptz)
language plpgsql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
begin
  if not hub.admin_session_ok(p_session) then raise exception 'not_authorized'; end if;
  return query select s.request_id, s.starts_at from hub.booking_slots s where s.chapter_id = hub.chapter() and s.request_id is not null;
end;
$$;

/** "Send booking link" for a request from before booking existed (or to resend). */
create function hub.admin_set_booking_hash(p_session text, p_request uuid, p_hash text)
returns table (email text, first_name text, reference bigint)
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
#variable_conflict use_column
begin
  if not hub.admin_session_ok(p_session) then raise exception 'not_authorized'; end if;
  return query
    update hub.open_requests set booking_hash = p_hash where id = p_request and chapter_id = hub.chapter()
    returning email, first_name, reference;
end;
$$;

-- ───────────── Applicant ─────────────

/** Right after a request is stored: its booking key's hash, once. */
create function hub.set_booking_hash(p_request uuid, p_hash text) returns void
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
begin
  update hub.open_requests set booking_hash = p_hash
   where id = p_request and chapter_id = hub.chapter() and (booking_hash is null or booking_hash = p_hash) -- the same form sent twice
     and created_at > now() - interval '10 minutes';
  if not found then raise exception 'not_authorized'; end if;
end;
$$;

create function hub.booking_request(p_request uuid, p_hash text) returns hub.open_requests
language plpgsql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  r hub.open_requests;
begin
  select * into r from hub.open_requests where id = p_request and chapter_id = hub.chapter() and booking_hash = p_hash;
  if not found then raise exception 'not_authorized'; end if;
  return r;
end;
$$;

create function hub.booking_info(p_request uuid, p_hash text)
returns table (first_name text, last_name text, email text, reference bigint, slot_id uuid, starts_at timestamptz, ends_at timestamptz, call_id uuid, timezone text)
language plpgsql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  r hub.open_requests := hub.booking_request(p_request, p_hash);
begin
  return query
    select r.first_name, r.last_name, r.email, r.reference, s.id, s.starts_at, s.ends_at,
           (select c.id from hub.open_calls c where c.request_id = r.id and c.status = 'open' limit 1),
           (select ch.timezone from hub.chapters ch where ch.id = r.chapter_id)
      from (select 1) one left join hub.booking_slots s on s.request_id = r.id;
end;
$$;

/** Free times from 2 hours from now to 4 weeks ahead. Never who booked the others. */
create function hub.booking_free_slots(p_request uuid, p_hash text) returns table (id uuid, starts_at timestamptz, ends_at timestamptz)
language plpgsql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  r hub.open_requests := hub.booking_request(p_request, p_hash);
begin
  return query
    select s.id, s.starts_at, s.ends_at from hub.booking_slots s
     where s.chapter_id = r.chapter_id and s.request_id is null
       and s.starts_at >= now() + interval '2 hours' and s.starts_at < now() + interval '28 days'
     order by s.starts_at
     limit 300;
end;
$$;

create function hub.book_slot(p_request uuid, p_hash text, p_slot uuid, p_new_call uuid, p_invite_hash text)
returns table (call_id uuid, starts_at timestamptz, ends_at timestamptz, changed boolean, booked_at timestamptz)
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
#variable_conflict use_column
declare
  r hub.open_requests := hub.booking_request(p_request, p_hash);
  sl hub.booking_slots;
  old hub.booking_slots;
  c hub.open_calls;
  v_changed boolean := false;
  v_booked timestamptz;
begin
  select * into sl from hub.booking_slots where id = p_slot and chapter_id = r.chapter_id for update;
  if not found then raise exception 'gone: that time is no longer available'; end if;
  if sl.request_id is not null and sl.request_id <> r.id then raise exception 'taken: that time was just taken'; end if;
  v_booked := sl.booked_at; -- already theirs (a double click): nothing changes
  if sl.request_id is null then
    if sl.starts_at < now() + interval '2 hours' then raise exception 'too_late: that time is too soon to book'; end if;
    if sl.starts_at >= now() + interval '28 days' then raise exception 'gone: that time is no longer available'; end if;
    select * into old from hub.booking_slots where request_id = r.id for update;
    if found then
      if old.starts_at < now() + interval '2 hours' then raise exception 'too_late: your interview is too soon to change'; end if;
      update hub.booking_slots set request_id = null, booked_at = null, reminded_at = null where id = old.id;
      v_changed := true;
    end if;
    update hub.booking_slots set request_id = r.id, booked_at = now(), reminded_at = null where id = sl.id returning booked_at into v_booked;
  end if;

  select * into c from hub.open_calls where request_id = r.id and status = 'open' for update;
  if found then
    update hub.open_calls set starts_at = sl.starts_at, ends_at = sl.ends_at where id = c.id returning * into c;
  else
    insert into hub.open_calls (id, chapter_id, request_id, invite_hash, title, starts_at, ends_at)
    values (p_new_call, r.chapter_id, r.id, p_invite_hash, left('Interview: ' || r.first_name || ' ' || left(r.last_name, 1) || '.', 120), sl.starts_at, sl.ends_at)
    returning * into c;
  end if;
  return query select c.id, sl.starts_at, sl.ends_at, v_changed, v_booked;
end;
$$;

create function hub.cancel_booking(p_request uuid, p_hash text) returns void
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  r hub.open_requests := hub.booking_request(p_request, p_hash);
  sl hub.booking_slots;
begin
  select * into sl from hub.booking_slots where request_id = r.id for update;
  if not found then return; end if;
  if sl.starts_at < now() + interval '2 hours' then raise exception 'too_late: your interview is too soon to cancel here'; end if;
  update hub.booking_slots set request_id = null, booked_at = null, reminded_at = null where id = sl.id;
  perform hub.end_scheduled_call(r.id);
end;
$$;

-- ───────────── The call link knows its time ─────────────

drop function hub.call_invite_info(uuid, text);
create function hub.call_invite_info(p_call uuid, p_invite_hash text)
returns table (name text, status text, starts_at timestamptz, ends_at timestamptz, timezone text)
language sql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
  select left(r.first_name || ' ' || left(r.last_name, 1) || '.', 80), c.status, c.starts_at, c.ends_at, ch.timezone
    from hub.open_calls c join hub.open_requests r on r.id = c.request_id join hub.chapters ch on ch.id = c.chapter_id
   where c.id = p_call and c.chapter_id = hub.chapter() and c.invite_hash = p_invite_hash
$$;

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

-- ───────────── Reminders (job runner) ─────────────

create function hub.due_interview_reminders()
returns table (slot_id uuid, starts_at timestamptz, ends_at timestamptz, first_name text, last_name text, email text, call_id uuid, request_id uuid, timezone text)
language sql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
  select s.id, s.starts_at, s.ends_at, r.first_name, r.last_name, r.email,
         (select c.id from hub.open_calls c where c.request_id = r.id and c.status = 'open' limit 1), r.id, ch.timezone
    from hub.booking_slots s
    join hub.open_requests r on r.id = s.request_id
    join hub.chapters ch on ch.id = s.chapter_id
   where s.chapter_id = hub.chapter() and s.reminded_at is null
     and s.starts_at > now() and s.starts_at <= now() + interval '90 minutes'
$$;

create function hub.mark_reminded(p_slot uuid) returns void
language sql security definer set search_path = pg_catalog, hub, pg_temp
as $$
  update hub.booking_slots set reminded_at = now() where id = p_slot and chapter_id = hub.chapter()
$$;

revoke execute on function
  hub.admin_add_slots(text, date, time, time, integer), hub.admin_list_slots(text), hub.admin_remove_slot(text, uuid),
  hub.end_scheduled_call(uuid), hub.admin_cancel_booking(text, uuid), hub.admin_request_booking(text, uuid),
  hub.admin_booking_times(text), hub.admin_set_booking_hash(text, uuid, text), hub.set_booking_hash(uuid, text),
  hub.booking_request(uuid, text), hub.booking_info(uuid, text), hub.booking_free_slots(uuid, text),
  hub.book_slot(uuid, text, uuid, uuid, text), hub.cancel_booking(uuid, text), hub.call_invite_info(uuid, text),
  hub.due_interview_reminders(), hub.mark_reminded(uuid)
from public;
grant execute on function
  hub.admin_add_slots(text, date, time, time, integer), hub.admin_list_slots(text), hub.admin_remove_slot(text, uuid),
  hub.admin_cancel_booking(text, uuid), hub.admin_request_booking(text, uuid), hub.admin_booking_times(text),
  hub.admin_set_booking_hash(text, uuid, text), hub.set_booking_hash(uuid, text), hub.booking_info(uuid, text),
  hub.booking_free_slots(uuid, text), hub.book_slot(uuid, text, uuid, uuid, text), hub.cancel_booking(uuid, text),
  hub.call_invite_info(uuid, text)
to hub_applicant_rt;
grant execute on function hub.due_interview_reminders(), hub.mark_reminded(uuid) to hub_jobs_rt;

reset role;
revoke create on schema hub from hub_definer;
