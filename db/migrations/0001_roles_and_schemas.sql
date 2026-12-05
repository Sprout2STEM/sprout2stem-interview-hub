-- 0001 — Database roles and schemas
--
-- Role model (see docs/DATABASE.md):
--   hub_owner        NOLOGIN. Owns every schema object. Row-level security is FORCED on every
--                    table, so even the owner does not bypass policies.
--   hub_definer      NOLOGIN, BYPASSRLS. Owns a small set of reviewed SECURITY DEFINER functions
--                    (policy helpers and guarded workflow functions). No one can log in as it.
--   hub_auth_rt      LOGIN. Sign-in and sessions only (schema hub_auth).
--   hub_applicant_rt LOGIN. Applicant-facing requests. No privileges on evaluation tables.
--   hub_staff_rt     LOGIN. Staff requests, filtered by row-level security.
--   hub_jobs_rt      LOGIN. Scheduled jobs (email queue, reminders, decision release).
--   hub_backup_ro    LOGIN, BYPASSRLS, read-only. Used only by the encrypted backup script.
--
-- None of the runtime (_rt) roles can bypass row-level security, own tables, or create objects.
-- Passwords are NOT set here; `scripts/set-role-passwords.ts` sets them from the environment.

do $$
declare
  r record;
begin
  for r in
    select * from (values
      ('hub_owner',        'nologin nobypassrls'),
      ('hub_definer',      'nologin bypassrls'),
      ('hub_auth_rt',      'login nobypassrls noinherit nocreatedb nocreaterole'),
      ('hub_applicant_rt', 'login nobypassrls noinherit nocreatedb nocreaterole'),
      ('hub_staff_rt',     'login nobypassrls noinherit nocreatedb nocreaterole'),
      ('hub_jobs_rt',      'login nobypassrls noinherit nocreatedb nocreaterole'),
      ('hub_backup_ro',    'login bypassrls noinherit nocreatedb nocreaterole')
    ) as t(name, attrs)
  loop
    if not exists (select 1 from pg_roles where rolname = r.name) then
      execute format('create role %I %s', r.name, r.attrs);
    else
      execute format('alter role %I %s', r.name, r.attrs);
    end if;
  end loop;
end
$$;

-- The migrating user needs membership to create objects as hub_owner and to hand
-- function ownership to hub_definer.
grant hub_owner to current_user;
grant hub_definer to current_user;

do $$
begin
  execute format('grant create, connect on database %I to hub_owner', current_database());
  execute format('grant connect on database %I to hub_auth_rt, hub_applicant_rt, hub_staff_rt, hub_jobs_rt, hub_backup_ro', current_database());
end
$$;

create schema if not exists hub authorization hub_owner;
create schema if not exists hub_auth authorization hub_owner;

revoke all on schema hub from public;
revoke all on schema hub_auth from public;

grant usage on schema hub to hub_definer, hub_applicant_rt, hub_staff_rt, hub_jobs_rt, hub_backup_ro;
grant usage on schema hub_auth to hub_definer, hub_auth_rt, hub_backup_ro;

-- Nothing we create is executable by PUBLIC unless explicitly granted. (Per-schema default
-- privileges cannot remove the global PUBLIC EXECUTE default, so this is set globally per role.)
alter default privileges for role hub_owner revoke execute on functions from public;
alter default privileges for role hub_definer revoke execute on functions from public;
