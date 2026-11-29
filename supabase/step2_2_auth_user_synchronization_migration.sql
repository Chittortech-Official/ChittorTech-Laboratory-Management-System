-- ==============================================================================
-- CHITTORTECH QA LABORATORY MANAGEMENT SYSTEM — STEP 2.2 AUTH USER SYNCHRONIZATION
-- Additive, transactional migration for:
--   1. Automatic cleanup of user_role_assignments & session invalidation when an
--      authentication account is permanently deleted from auth.users.
--   2. Zero cascading deletion of historical laboratory records, audit logs,
--      account requests, or support tickets.
--
-- IMPORTANT:
-- - Does NOT create or modify RLS policies.
-- - Does NOT automatically delete existing orphaned rows (see read-only orphan
--   detection query at the bottom for manual review).
-- - Run manually in Supabase SQL Editor after step2_1_security_and_session_migration.sql.
-- ==============================================================================

BEGIN;

-- 1. Trigger function to synchronize role assignments & revoke sessions on auth.users deletion
create or replace function public.ct_handle_auth_user_deleted()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_now timestamp with time zone := now();
begin
  -- Immediately invalidate all prior custom application sessions for this user_id
  insert into public.ct_user_session_cutoffs (user_id, revoked_before, reason, updated_at)
  values (old.id::text, v_now, 'auth_user_deleted', v_now)
  on conflict (user_id) do update
  set
    revoked_before = greatest(ct_user_session_cutoffs.revoked_before, excluded.revoked_before),
    reason = 'auth_user_deleted',
    updated_at = v_now;

  update public.ct_user_sessions
  set
    revoked_at = coalesce(revoked_at, v_now),
    revoked_reason = coalesce(revoked_reason, 'auth_user_deleted')
  where user_id = old.id::text
    and revoked_at is null;

  -- Remove stale role assignment so deleted user never appears as active in User Management.
  -- Historical laboratory_records, audit logs, and account_requests remain 100% preserved.
  delete from public.user_role_assignments
  where user_id = old.id::text;

  return old;
end;
$$;

drop trigger if exists trg_auth_user_deleted_sync on auth.users;
create trigger trg_auth_user_deleted_sync
  after delete on auth.users
  for each row execute function public.ct_handle_auth_user_deleted();

notify pgrst, 'reload schema';

COMMIT;

-- ==============================================================================
-- READ-ONLY ORPHAN DETECTION QUERY (Run separately to inspect existing orphans)
-- ==============================================================================
-- select
--   r.id,
--   r.user_id,
--   r.email,
--   r.full_name,
--   r.role,
--   r.is_active,
--   r.created_at
-- from public.user_role_assignments r
-- left join auth.users u on u.id::text = r.user_id and u.deleted_at is null
-- where u.id is null;

-- ==============================================================================
-- OPTIONAL REVIEWED ORPHAN RECONCILIATION (Run ONLY after reviewing query above)
-- ==============================================================================
-- begin;
-- insert into public.ct_user_session_cutoffs (user_id, revoked_before, reason, updated_at)
-- select r.user_id, now(), 'orphaned_auth_user_cleanup', now()
-- from public.user_role_assignments r
-- left join auth.users u on u.id::text = r.user_id and u.deleted_at is null
-- where u.id is null
-- on conflict (user_id) do update
-- set revoked_before = greatest(ct_user_session_cutoffs.revoked_before, excluded.revoked_before),
--     reason = 'orphaned_auth_user_cleanup',
--     updated_at = now();
--
-- delete from public.user_role_assignments r
-- where not exists (
--   select 1 from auth.users u
--   where u.id::text = r.user_id and u.deleted_at is null
-- );
-- commit;

