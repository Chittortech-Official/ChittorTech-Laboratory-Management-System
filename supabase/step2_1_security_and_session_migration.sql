-- ==============================================================================
-- CHITTORTECH QA LABORATORY MANAGEMENT SYSTEM — STEP 2.1 SECURITY & SESSION MIGRATION
-- Additive, transactional migration for:
--   1. Shared PostgreSQL-backed login attempt tracking & lockout (ct_login_security_records + RPC)
--   2. Server-authoritative session revocation (ct_user_sessions & ct_user_session_cutoffs)
--   3. Password management audit log actions (PASSWORD_RESET_INITIATED, PASSWORD_UPDATED)
--
-- IMPORTANT:
-- - Does NOT create or modify RLS policies (RLS updates deferred per founder decision).
-- - Protects all new internal security tables via REVOKE/GRANT (service_role only).
-- - Preserves 100% of existing data, role assignments, laboratory records, and audit logs.
-- - Run manually in Supabase SQL Editor.
-- ==============================================================================

BEGIN;

-- 1. Shared Database-Backed Login Attempt, IP Rate-Limit & Turnstile Replay Store
create table if not exists public.ct_login_security_records (
  guard_key text primary key,
  record_type text not null check (record_type in ('account', 'ip', 'turnstile_token')),
  failed_attempts integer not null default 0,
  locked_until timestamp with time zone,
  window_timestamps jsonb not null default '[]'::jsonb,
  expires_at timestamp with time zone,
  updated_at timestamp with time zone not null default now()
);

create index if not exists idx_ct_login_security_expires_at
  on public.ct_login_security_records (expires_at);

revoke all on public.ct_login_security_records from public, anon, authenticated;
grant all on public.ct_login_security_records to service_role;

-- Atomic failed-login increment & 5-minute lockout RPC (race-safe under concurrent requests)
create or replace function public.ct_record_login_failure(
  p_guard_key text,
  p_max_attempts integer default 3,
  p_lockout_seconds integer default 300
)
returns table (
  failed_attempts integer,
  locked_until timestamp with time zone,
  is_locked boolean
)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_now timestamp with time zone := now();
  v_rec public.ct_login_security_records%rowtype;
  v_next_attempts integer;
  v_next_locked_until timestamp with time zone;
begin
  insert into public.ct_login_security_records (
    guard_key,
    record_type,
    failed_attempts,
    locked_until,
    expires_at,
    updated_at
  )
  values (
    p_guard_key,
    'account',
    1,
    case when p_max_attempts <= 1 then v_now + make_interval(secs => p_lockout_seconds) else null end,
    v_now + interval '1 hour',
    v_now
  )
  on conflict (guard_key) do update
  set
    failed_attempts = case
      when ct_login_security_records.locked_until is not null and ct_login_security_records.locked_until > v_now
        then ct_login_security_records.failed_attempts
      when ct_login_security_records.locked_until is not null and ct_login_security_records.locked_until <= v_now
        then 1
      else least(p_max_attempts, ct_login_security_records.failed_attempts + 1)
    end,
    locked_until = case
      when ct_login_security_records.locked_until is not null and ct_login_security_records.locked_until > v_now
        then ct_login_security_records.locked_until
      when ct_login_security_records.locked_until is not null and ct_login_security_records.locked_until <= v_now
        then case when p_max_attempts <= 1 then v_now + make_interval(secs => p_lockout_seconds) else null end
      when least(p_max_attempts, ct_login_security_records.failed_attempts + 1) >= p_max_attempts
        then v_now + make_interval(secs => p_lockout_seconds)
      else null
    end,
    expires_at = v_now + interval '1 hour',
    updated_at = v_now
  returning * into v_rec;

  v_next_attempts := v_rec.failed_attempts;
  v_next_locked_until := v_rec.locked_until;

  return query
  select
    v_next_attempts,
    v_next_locked_until,
    (v_next_locked_until is not null and v_next_locked_until > v_now);
end;
$$;

revoke all on function public.ct_record_login_failure(text, integer, integer) from public, anon, authenticated;
grant execute on function public.ct_record_login_failure(text, integer, integer) to service_role;

-- 2. Database-Backed Session Revocation Tables
create table if not exists public.ct_user_sessions (
  sid text primary key,
  user_id text not null,
  revoked_at timestamp with time zone,
  revoked_reason text,
  expires_at timestamp with time zone not null,
  created_at timestamp with time zone not null default now()
);

create index if not exists idx_ct_user_sessions_user_id on public.ct_user_sessions (user_id);
create index if not exists idx_ct_user_sessions_expires_at on public.ct_user_sessions (expires_at);

revoke all on public.ct_user_sessions from public, anon, authenticated;
grant all on public.ct_user_sessions to service_role;

create table if not exists public.ct_user_session_cutoffs (
  user_id text primary key,
  revoked_before timestamp with time zone not null default now(),
  reason text,
  updated_at timestamp with time zone not null default now()
);

revoke all on public.ct_user_session_cutoffs from public, anon, authenticated;
grant all on public.ct_user_session_cutoffs to service_role;

-- 3. Extend laboratory_audit_logs action constraint for password management
do $$
declare
  v_allowed text[] := array[
    'CREATE', 'UPDATE', 'DELETE', 'RESTORE',
    'ACCOUNT_APPROVED', 'ACCOUNT_REJECTED', 'ACCOUNT_INVITE_RETRIED',
    'ROLE_ASSIGNED', 'USER_ACTIVATED', 'USER_DEACTIVATED',
    'ROLE_UPGRADE_REQUESTED', 'ROLE_UPGRADE_APPROVED', 'ROLE_UPGRADE_REJECTED',
    'PASSWORD_RESET_INITIATED', 'PASSWORD_UPDATED'
  ];
  v_extra text[];
  v_sql text;
begin
  select array_agg(distinct action)
  into v_extra
  from public.laboratory_audit_logs
  where action is not null and not (action = any(v_allowed));

  if v_extra is not null and array_length(v_extra, 1) > 0 then
    v_allowed := v_allowed || v_extra;
  end if;

  select string_agg(quote_literal(x), ', ') into v_sql from unnest(v_allowed) as x;
  alter table public.laboratory_audit_logs drop constraint if exists laboratory_audit_logs_action_check;
  execute format(
    'alter table public.laboratory_audit_logs add constraint laboratory_audit_logs_action_check check (action in (%s))',
    v_sql
  );
end $$;

notify pgrst, 'reload schema';

COMMIT;

