-- 0006 — Backup and restore support
-- The backup role may read the migration ledger (so a backup records its schema version).
-- hub.scrub_restored_subject re-applies a deletion to data that came back from a backup.
-- No runtime role can execute it; only the database administrator running a restore.

grant usage on schema hub_meta to hub_backup_ro;
grant select on hub_meta.schema_migrations to hub_backup_ro;

grant create on schema hub to hub_definer;
set role hub_definer;

create function hub.scrub_restored_subject(p_subject uuid, p_subject_hash text) returns void
language plpgsql security definer set search_path = pg_catalog, hub, hub_auth, pg_temp
as $$
begin
  if exists (select 1 from hub.staff_members where user_id = p_subject) then
    return; -- staff accounts are never removed by tombstones
  end if;
  delete from hub.applications where applicant_user_id = p_subject;
  delete from hub.applicant_profiles where user_id = p_subject;
  delete from hub.notifications where user_id = p_subject;
  delete from hub.outbound_emails where to_user_id = p_subject;
  delete from hub.consent_records where user_id = p_subject;
  delete from hub.device_checks where user_id = p_subject;
  delete from hub.room_presence where user_id = p_subject;
  update hub.attendance_events set user_id = null where user_id = p_subject;
  update hub.audit_events
     set actor_user_id = case when actor_user_id = p_subject then null else actor_user_id end,
         target_id = case when target_id = p_subject::text then 'redacted:' || left(p_subject_hash, 12) else target_id end,
         metadata = metadata - 'email' - 'name'
   where actor_user_id = p_subject or target_id = p_subject::text;
  update hub.deletion_requests set subject_user_id = null where subject_user_id = p_subject;
  delete from hub_auth.users where id = p_subject;
  insert into hub.deletion_tombstones (subject_hash) values (p_subject_hash) on conflict do nothing;
end;
$$;

reset role;
revoke create on schema hub from hub_definer;
revoke execute on function hub.scrub_restored_subject(uuid, text) from public;
