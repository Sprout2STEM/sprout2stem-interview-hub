-- 0007 — Let reviewed deletions cascade through locked records.
-- Deleting an applicant (hub.execute_deletion / hub.scrub_restored_subject) cascades from
-- applications to interviews, scorecards and decisions. PostgreSQL runs those cascaded deletes as
-- the table owner from inside its referential-integrity triggers, so the immutability triggers saw
-- current_user = hub_owner and refused. A cascaded delete is recognisable because it runs at
-- trigger depth > 1; direct UPDATE/DELETE by any role is still refused. Applications themselves can
-- only be deleted by the reviewed definer functions (no runtime role holds DELETE on them).

set role hub_owner;

create or replace function hub.trg_definer_only() returns trigger
language plpgsql
as $$
begin
  if current_user = 'hub_definer' then
    return coalesce(new, old);
  end if;
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then
    return old; -- cascaded from a reviewed deletion
  end if;
  raise exception 'immutable: % rows change only through reviewed workflow functions', tg_table_name;
end;
$$;

create or replace function hub.trg_scorecard_lock() returns trigger
language plpgsql
as $$
declare
  v_status text;
begin
  if current_user = 'hub_definer' then
    return coalesce(new, old);
  end if;
  if tg_op = 'DELETE' then
    if pg_trigger_depth() > 1 then
      return old; -- cascaded from a reviewed deletion
    end if;
    raise exception 'immutable: scorecards and scores cannot be deleted';
  end if;
  if tg_table_name = 'scorecards' then
    if old.status = 'submitted' then raise exception 'immutable: submitted scorecards change only through an amendment'; end if;
    if new.status <> old.status then raise exception 'immutable: use submit_scorecard'; end if;
    if new.staff_member_id <> old.staff_member_id or new.interview_id <> old.interview_id or new.rubric_id <> old.rubric_id then
      raise exception 'immutable: scorecard ownership cannot change';
    end if;
  else
    select status into v_status from hub.scorecards where id = old.scorecard_id;
    if v_status = 'submitted' then raise exception 'immutable: submitted scorecards change only through an amendment'; end if;
    if new.scorecard_id <> old.scorecard_id or new.criterion_id <> old.criterion_id then
      raise exception 'immutable: score identity cannot change';
    end if;
  end if;
  return new;
end;
$$;

reset role;
