-- 0018 — Scorecards and decisions for open interview requests (owner's decision, 2026-12-12).
--
-- • Interviewers score a request on its department's rubric (the track's rubric_id): a level 1–4 per
--   criterion with an optional note, a recommendation and a summary. There are no accounts, so a
--   scorecard belongs to the name the interviewer types: one per name per request, ignoring case and
--   surrounding spaces. Drafts may have gaps; submitting needs every criterion and a recommendation.
-- • Once the round's min_interviewers have submitted, the team sends one decision (accept, waitlist
--   or decline). That marks the request handled and locks its scorecards. The Hub emails it.
-- • Everything is read and written through SECURITY DEFINER functions that check the admin session.
--   The old hub.scorecards / hub.decisions belong to the account-based staff hub and stay unused here.

create table hub.open_scorecards (
  id             uuid primary key default gen_random_uuid(),
  chapter_id     uuid not null references hub.chapters(id),
  request_id     uuid not null references hub.open_requests(id) on delete cascade,
  rubric_id      uuid not null references hub.rubrics(id),
  scorer_name    text not null check (length(scorer_name) between 1 and 80),
  status         text not null default 'draft' check (status in ('draft', 'submitted')),
  recommendation text check (recommendation in ('strong_yes', 'yes', 'no', 'strong_no')),
  summary        text not null default '' check (length(summary) <= 4000),
  submitted_at   timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  check (status = 'draft' or (recommendation is not null and submitted_at is not null))
);
create unique index open_scorecards_one_per_name on hub.open_scorecards (request_id, lower(scorer_name));

create table hub.open_criterion_scores (
  scorecard_id uuid not null references hub.open_scorecards(id) on delete cascade,
  criterion_id uuid not null references hub.rubric_criteria(id),
  chapter_id   uuid not null references hub.chapters(id),
  score        integer check (score between 1 and 4),
  note         text not null default '' check (length(note) <= 2000),
  primary key (scorecard_id, criterion_id)
);

create table hub.open_decisions (
  request_id uuid primary key references hub.open_requests(id) on delete cascade,
  chapter_id uuid not null references hub.chapters(id),
  outcome    text not null check (outcome in ('accept', 'waitlist', 'decline')),
  note       text not null default '' check (length(note) <= 2000),
  decided_at timestamptz not null default now()
);

alter table hub.open_scorecards enable row level security;
alter table hub.open_scorecards force row level security;
alter table hub.open_criterion_scores enable row level security;
alter table hub.open_criterion_scores force row level security;
alter table hub.open_decisions enable row level security;
alter table hub.open_decisions force row level security;
grant all on hub.open_scorecards, hub.open_criterion_scores, hub.open_decisions to hub_definer;
grant select on hub.open_scorecards, hub.open_criterion_scores, hub.open_decisions to hub_backup_ro;

grant create on schema hub to hub_definer;
set role hub_definer;

/** The request's rubric id (null when its department has none), after checking it's this chapter's. */
create function hub.request_rubric_id(p_request uuid) returns uuid
language sql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
  select t.rubric_id from hub.open_requests r join hub.tracks t on t.id = r.track_id
   where r.id = p_request and r.chapter_id = hub.chapter()
$$;

/** The rubric's criteria, each with its four described levels. Empty when the department has no rubric. */
create function hub.admin_request_rubric(p_hash text, p_request uuid)
returns table (rubric_id uuid, rubric_name text, criterion_id uuid, "position" integer, name text, description text, levels jsonb)
language plpgsql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
begin
  if not hub.admin_session_ok(p_hash) then raise exception 'not_authorized'; end if;
  return query
    select rb.id, rb.name, c.id, c.position, c.name, c.description,
           coalesce((select jsonb_agg(jsonb_build_object('level', l.level, 'descriptor', l.descriptor) order by l.level)
                       from hub.rubric_levels l where l.criterion_id = c.id), '[]'::jsonb)
      from hub.rubrics rb join hub.rubric_criteria c on c.rubric_id = rb.id
     where rb.id = hub.request_rubric_id(p_request)
     order by c.position;
end;
$$;

/** The department's interview questions, with the guidance for interviewers. */
create function hub.admin_request_kit(p_hash text, p_request uuid)
returns table ("position" integer, prompt text, guidance text, minutes integer)
language plpgsql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
begin
  if not hub.admin_session_ok(p_hash) then raise exception 'not_authorized'; end if;
  return query
    select i.position, q.prompt, q.guidance, i.minutes
      from hub.open_requests r
      join hub.tracks t on t.id = r.track_id
      join hub.kit_items i on i.kit_id = t.kit_id
      join hub.questions q on q.id = i.question_id
     where r.id = p_request and r.chapter_id = hub.chapter()
     order by i.position;
end;
$$;

create function hub.admin_list_scorecards(p_hash text, p_request uuid)
returns table (id uuid, scorer_name text, status text, recommendation text, summary text, updated_at timestamptz, submitted_at timestamptz, scores jsonb)
language plpgsql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
begin
  if not hub.admin_session_ok(p_hash) then raise exception 'not_authorized'; end if;
  return query
    select sc.id, sc.scorer_name, sc.status, sc.recommendation, sc.summary, sc.updated_at, sc.submitted_at,
           coalesce((select jsonb_agg(jsonb_build_object('criterion_id', x.criterion_id, 'score', x.score, 'note', x.note) order by c.position)
                       from hub.open_criterion_scores x join hub.rubric_criteria c on c.id = x.criterion_id
                      where x.scorecard_id = sc.id), '[]'::jsonb)
      from hub.open_scorecards sc
     where sc.request_id = p_request and sc.chapter_id = hub.chapter()
     order by sc.submitted_at nulls last, sc.created_at;
end;
$$;

/**
 * Saves (or updates) the scorecard of the interviewer with that name. p_scores is
 * [{criterion_id, score (1–4 or null), note}]. Submitting needs every criterion and a recommendation.
 */
create function hub.admin_save_scorecard(p_hash text, p_request uuid, p_scorer text, p_scores jsonb, p_recommendation text, p_summary text, p_submit boolean)
returns uuid
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  v_name text := btrim(coalesce(p_scorer, ''));
  v_rubric uuid;
  v_id uuid;
  v_item jsonb;
  v_criterion uuid;
  v_score integer;
  v_missing integer;
begin
  if not hub.admin_session_ok(p_hash) then raise exception 'not_authorized'; end if;
  if not exists (select 1 from hub.open_requests where id = p_request and chapter_id = hub.chapter()) then raise exception 'not_found'; end if;
  if length(v_name) not between 1 and 80 then raise exception 'validation: write your name'; end if;
  v_rubric := hub.request_rubric_id(p_request);
  if v_rubric is null then raise exception 'validation: this department has no rubric yet'; end if;
  if exists (select 1 from hub.open_decisions where request_id = p_request) then
    raise exception 'validation: a decision has been sent, so scorecards are locked';
  end if;
  if p_recommendation is not null and p_recommendation not in ('strong_yes', 'yes', 'no', 'strong_no') then
    raise exception 'validation: choose a recommendation';
  end if;
  if jsonb_typeof(coalesce(p_scores, '[]'::jsonb)) <> 'array' then raise exception 'validation: a score doesn''t match this department''s rubric'; end if;
  for v_item in select * from jsonb_array_elements(coalesce(p_scores, '[]'::jsonb)) loop
    begin
      v_criterion := (v_item ->> 'criterion_id')::uuid;
      v_score := (v_item ->> 'score')::integer;
    exception when others then
      raise exception 'validation: a score doesn''t match this department''s rubric';
    end;
    if not exists (select 1 from hub.rubric_criteria where id = v_criterion and rubric_id = v_rubric)
       or (v_score is not null and v_score not between 1 and 4) then
      raise exception 'validation: a score doesn''t match this department''s rubric';
    end if;
  end loop;
  if p_submit then
    select count(*) into v_missing from hub.rubric_criteria c
     where c.rubric_id = v_rubric
       and not exists (select 1 from jsonb_array_elements(coalesce(p_scores, '[]'::jsonb)) e
                        where (e ->> 'criterion_id')::uuid = c.id and (e ->> 'score') is not null);
    if v_missing > 0 then raise exception 'validation: score every criterion before submitting'; end if;
    if p_recommendation is null then raise exception 'validation: choose a recommendation before submitting'; end if;
  end if;

  select id into v_id from hub.open_scorecards where request_id = p_request and lower(scorer_name) = lower(v_name) for update;
  if v_id is null then
    insert into hub.open_scorecards (chapter_id, request_id, rubric_id, scorer_name, status, recommendation, summary, submitted_at)
    values (hub.chapter(), p_request, v_rubric, v_name, case when p_submit then 'submitted' else 'draft' end, p_recommendation,
            left(coalesce(p_summary, ''), 4000), case when p_submit then now() end)
    returning id into v_id;
  else
    update hub.open_scorecards
       set scorer_name = v_name, rubric_id = v_rubric, status = case when p_submit then 'submitted' else 'draft' end,
           recommendation = p_recommendation, summary = left(coalesce(p_summary, ''), 4000),
           submitted_at = case when p_submit then now() end, updated_at = now()
     where id = v_id;
    delete from hub.open_criterion_scores where scorecard_id = v_id;
  end if;
  insert into hub.open_criterion_scores (scorecard_id, criterion_id, chapter_id, score, note)
  select v_id, (e ->> 'criterion_id')::uuid, hub.chapter(), (e ->> 'score')::integer, left(coalesce(e ->> 'note', ''), 2000)
    from jsonb_array_elements(coalesce(p_scores, '[]'::jsonb)) e
  on conflict (scorecard_id, criterion_id) do nothing;
  return v_id;
end;
$$;

create function hub.admin_delete_scorecard(p_hash text, p_scorecard uuid) returns void
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
begin
  if not hub.admin_session_ok(p_hash) then raise exception 'not_authorized'; end if;
  if exists (select 1 from hub.open_scorecards sc join hub.open_decisions d on d.request_id = sc.request_id where sc.id = p_scorecard) then
    raise exception 'validation: a decision has been sent, so scorecards are locked';
  end if;
  delete from hub.open_scorecards where id = p_scorecard and chapter_id = hub.chapter();
end;
$$;

/** The decision (outcome null before one is sent), how many scorecards are submitted, and how many the round needs. */
create function hub.admin_get_decision(p_hash text, p_request uuid)
returns table (outcome text, note text, decided_at timestamptz, submitted integer, needed integer)
language plpgsql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
begin
  if not hub.admin_session_ok(p_hash) then raise exception 'not_authorized'; end if;
  return query
    select d.outcome, coalesce(d.note, ''), d.decided_at,
           (select count(*)::int from hub.open_scorecards sc where sc.request_id = r.id and sc.status = 'submitted'),
           c.min_interviewers
      from hub.open_requests r
      join hub.cycles c on c.id = r.cycle_id
      left join hub.open_decisions d on d.request_id = r.id
     where r.id = p_request and r.chapter_id = hub.chapter();
end;
$$;

/** Records the decision and marks the request handled; returns who to email. The Hub sends the email. */
create function hub.admin_decide(p_hash text, p_request uuid, p_outcome text, p_note text)
returns table (first_name text, email text, guardian_email text, department text)
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
declare
  r hub.open_requests;
  v_needed integer;
  v_submitted integer;
begin
  if not hub.admin_session_ok(p_hash) then raise exception 'not_authorized'; end if;
  select * into r from hub.open_requests where id = p_request and chapter_id = hub.chapter() for update;
  if not found then raise exception 'not_found'; end if;
  if p_outcome is null or p_outcome not in ('accept', 'waitlist', 'decline') then raise exception 'validation: choose a decision'; end if;
  if exists (select 1 from hub.open_decisions where request_id = p_request) then raise exception 'validation: a decision was already sent'; end if;
  select c.min_interviewers into v_needed from hub.cycles c where c.id = r.cycle_id;
  select count(*)::int into v_submitted from hub.open_scorecards where request_id = p_request and status = 'submitted';
  if v_submitted < v_needed then
    raise exception 'validation: the decision opens once % interviewers have submitted scorecards', v_needed;
  end if;
  insert into hub.open_decisions (request_id, chapter_id, outcome, note) values (p_request, r.chapter_id, p_outcome, left(btrim(coalesce(p_note, '')), 2000));
  update hub.open_requests set handled_at = coalesce(handled_at, now()) where id = p_request;
  return query
    select r.first_name, r.email, r.guardian_email, d.name
      from hub.tracks t join hub.departments d on d.id = t.department_id
     where t.id = r.track_id;
end;
$$;

/** For the request list: submitted scorecards, how many the round needs (0 when there's no rubric), and the decision. */
create function hub.admin_request_progress(p_hash text)
returns table (request_id uuid, submitted integer, needed integer, outcome text)
language plpgsql stable security definer set search_path = pg_catalog, hub, pg_temp
as $$
begin
  if not hub.admin_session_ok(p_hash) then raise exception 'not_authorized'; end if;
  return query
    select r.id,
           (select count(*)::int from hub.open_scorecards sc where sc.request_id = r.id and sc.status = 'submitted'),
           case when t.rubric_id is null then 0 else c.min_interviewers end,
           d.outcome
      from hub.open_requests r
      join hub.cycles c on c.id = r.cycle_id
      join hub.tracks t on t.id = r.track_id
      left join hub.open_decisions d on d.request_id = r.id
     where r.chapter_id = hub.chapter();
end;
$$;

revoke execute on function
  hub.request_rubric_id(uuid), hub.admin_request_rubric(text, uuid), hub.admin_request_kit(text, uuid),
  hub.admin_list_scorecards(text, uuid), hub.admin_save_scorecard(text, uuid, text, jsonb, text, text, boolean),
  hub.admin_delete_scorecard(text, uuid), hub.admin_get_decision(text, uuid), hub.admin_decide(text, uuid, text, text),
  hub.admin_request_progress(text)
from public;
grant execute on function
  hub.admin_request_rubric(text, uuid), hub.admin_request_kit(text, uuid),
  hub.admin_list_scorecards(text, uuid), hub.admin_save_scorecard(text, uuid, text, jsonb, text, text, boolean),
  hub.admin_delete_scorecard(text, uuid), hub.admin_get_decision(text, uuid), hub.admin_decide(text, uuid, text, text),
  hub.admin_request_progress(text)
to hub_applicant_rt;

reset role;
revoke create on schema hub from hub_definer;
