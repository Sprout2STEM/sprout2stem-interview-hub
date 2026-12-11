-- 0017 — Every free interview time is bookable until it starts (owner's decision, 2026-12-11).
--
-- 0016 hid times less than 2 hours away and more than 4 weeks ahead, and stopped changes and
-- cancellations 2 hours before. The owner wants applicants to see every time the team adds, so
-- those limits are gone: a time can be booked, changed or cancelled until it starts.

grant create on schema hub to hub_definer;
set role hub_definer;

/** Every free time that hasn't started yet. Never who booked the others. */
create or replace function hub.booking_free_slots(p_request uuid, p_hash text) returns table (id uuid, starts_at timestamptz, ends_at timestamptz)
language plpgsql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  r hub.open_requests := hub.booking_request(p_request, p_hash);
begin
  return query
    select s.id, s.starts_at, s.ends_at from hub.booking_slots s
     where s.chapter_id = r.chapter_id and s.request_id is null and s.starts_at > now()
     order by s.starts_at
     limit 500;
end;
$$;

create or replace function hub.book_slot(p_request uuid, p_hash text, p_slot uuid, p_new_call uuid, p_invite_hash text)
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
    if sl.starts_at <= now() then raise exception 'too_late: that time has already started'; end if;
    select * into old from hub.booking_slots where request_id = r.id for update;
    if found then
      if old.starts_at <= now() then raise exception 'too_late: your interview has already started, so it can''t be changed'; end if;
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

create or replace function hub.cancel_booking(p_request uuid, p_hash text) returns void
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  r hub.open_requests := hub.booking_request(p_request, p_hash);
  sl hub.booking_slots;
begin
  select * into sl from hub.booking_slots where request_id = r.id for update;
  if not found then return; end if;
  if sl.starts_at <= now() then raise exception 'too_late: your interview has already started, so it can''t be cancelled'; end if;
  update hub.booking_slots set request_id = null, booked_at = null, reminded_at = null where id = sl.id;
  perform hub.end_scheduled_call(r.id);
end;
$$;

reset role;
revoke create on schema hub from hub_definer;
