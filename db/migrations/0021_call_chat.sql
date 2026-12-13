-- 0021 — Chat inside interview calls (owner's request, 2026-12-13).
--
-- Chat messages travel like the call's setup messages (hub.open_call_signals, kind 'chat'), so the
-- existing rules apply: only admitted people send or receive them, a waiting applicant gets nothing,
-- you see messages sent after you joined, and the job runner deletes them a day later
-- (hub.prune_call_signals). Nothing is kept on the request.
--
-- • A message is 1 to 500 characters after trimming, and goes to everyone (no private messages).
-- • At most 20 chat messages a minute per person (on top of call_send's overall limit).

alter table hub.open_call_signals drop constraint open_call_signals_kind_check;
alter table hub.open_call_signals add constraint open_call_signals_kind_check
  check (kind in ('join', 'offer', 'answer', 'candidate', 'leave', 'media', 'admitted', 'denied', 'ended', 'chat'));

grant create on schema hub to hub_definer;
set role hub_definer;

-- As in 0015, plus 'chat'.
create or replace function hub.call_send(p_call uuid, p_person uuid, p_secret_hash text, p_to uuid, p_kind text, p_payload jsonb) returns bigint
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  p hub.open_call_people := hub.call_person(p_call, p_person, p_secret_hash);
  v_id bigint;
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb);
  v_text text;
begin
  if (select status from hub.open_calls where id = p_call) <> 'open' then raise exception 'ended: this call has ended'; end if;
  if p.state <> 'admitted' then raise exception 'not_authorized'; end if;
  if p_kind not in ('join', 'offer', 'answer', 'candidate', 'leave', 'media', 'chat') then raise exception 'validation: unknown message'; end if;
  if p_to is not null and not exists (select 1 from hub.open_call_people where id = p_to and call_id = p_call) then raise exception 'not_found'; end if;
  if (select count(*) from hub.open_call_signals where from_person = p_person and created_at > now() - interval '10 minutes') >= 400 then
    raise exception 'rate_limited';
  end if;
  if p_kind = 'chat' then
    if p_to is not null then raise exception 'validation: chat goes to everyone'; end if;
    v_text := trim(coalesce(v_payload->>'text', ''));
    if v_text = '' then raise exception 'validation: write a message'; end if;
    if length(v_text) > 500 then raise exception 'validation: messages can be up to 500 characters'; end if;
    if (select count(*) from hub.open_call_signals
         where from_person = p_person and kind = 'chat' and created_at > now() - interval '1 minute') >= 20 then
      raise exception 'rate_limited';
    end if;
    v_payload := jsonb_build_object('text', v_text);
  end if;
  insert into hub.open_call_signals (call_id, from_person, to_person, kind, payload)
  values (p_call, p_person, p_to, p_kind, v_payload)
  returning id into v_id;
  if p_kind = 'leave' then update hub.open_call_people set state = 'left' where id = p_person; end if;
  return v_id;
end;
$$;

reset role;
revoke create on schema hub from hub_definer;
