-- 0008 — Tombstone export and authenticator reset.
-- hub.list_tombstones(): the President or a Super Admin exports deletion tombstones (one-way
--   hashes, no personal data) to keep with backups, so a restore can re-apply later deletions.
-- hub.reset_staff_mfa(staff_member_id): the President or a Super Admin removes ANOTHER staff
--   member's authenticator (lost phone and lost recovery codes). Their sessions end and they must
--   set up a new authenticator at the next sign-in. Both actions are written to the activity log.

grant create on schema hub to hub_definer;
set role hub_definer;

create function hub.list_tombstones() returns table (subject_hash text, deleted_at timestamptz)
language plpgsql security definer set search_path = pg_catalog, hub, pg_temp
as $$
begin
  if hub.actor_kind() <> 'staff' or hub.uid() is null or hub.chapter() is null
     or not hub.has_any_role(array['super_admin', 'president']) then
    raise exception 'Only the President or a Super Admin can export deletion tombstones.' using errcode = '42501';
  end if;
  perform hub.audit('privacy.tombstones_exported', 'chapter', hub.chapter()::text);
  return query select t.subject_hash, t.deleted_at from hub.deletion_tombstones t order by t.deleted_at, t.subject_hash;
end;
$$;

create function hub.reset_staff_mfa(p_staff_member_id uuid) returns void
language plpgsql security definer set search_path = pg_catalog, hub, hub_auth, pg_temp
as $$
declare
  v_user uuid;
begin
  if hub.actor_kind() <> 'staff' or hub.uid() is null or hub.chapter() is null
     or not hub.has_any_role(array['super_admin', 'president']) then
    raise exception 'Only the President or a Super Admin can reset an authenticator.' using errcode = '42501';
  end if;
  select user_id into v_user from hub.staff_members where id = p_staff_member_id and chapter_id = hub.chapter();
  if v_user is null then
    raise exception 'Staff member not found.' using errcode = 'P0002';
  end if;
  if v_user = hub.uid() then
    raise exception 'You can''t reset your own authenticator. Use a recovery code or ask another President or Super Admin.' using errcode = '42501';
  end if;
  delete from hub_auth.totp_factors where user_id = v_user;
  update hub_auth.sessions set revoked_at = now() where user_id = v_user and revoked_at is null;
  perform hub.audit('security.totp_reset', 'staff_member', p_staff_member_id::text);
end;
$$;

reset role;
revoke create on schema hub from hub_definer;
revoke execute on function hub.list_tombstones(), hub.reset_staff_mfa(uuid) from public;
grant execute on function hub.list_tombstones(), hub.reset_staff_mfa(uuid) to hub_staff_rt;
