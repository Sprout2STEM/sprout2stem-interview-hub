-- 0019 — Two small lookups for the Hub's garden effects (owner's request, 2026-12-12). Read-only.
--
-- • hub.booking_heard_back: the booking page's growth strip shows "Hear back" as reached once a
--   decision has been sent. Says only whether one was sent, never which.
-- • hub.admin_recent_slots: the times the team added in the last 30 seconds, so the page can let
--   them sprout in once after Add times.

grant create on schema hub to hub_definer;
set role hub_definer;

create function hub.booking_heard_back(p_request uuid, p_hash text) returns boolean
language plpgsql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  r hub.open_requests := hub.booking_request(p_request, p_hash);
begin
  return exists (select 1 from hub.open_decisions where request_id = r.id);
end;
$$;

create function hub.admin_recent_slots(p_hash text) returns table (id uuid)
language plpgsql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
begin
  if not hub.admin_session_ok(p_hash) then raise exception 'not_authorized'; end if;
  return query
    select s.id from hub.booking_slots s
     where s.chapter_id = hub.chapter() and s.created_at > now() - interval '30 seconds';
end;
$$;

revoke execute on function hub.booking_heard_back(uuid, text), hub.admin_recent_slots(text) from public;
grant execute on function hub.booking_heard_back(uuid, text), hub.admin_recent_slots(text) to hub_applicant_rt;

reset role;
revoke create on schema hub from hub_definer;
