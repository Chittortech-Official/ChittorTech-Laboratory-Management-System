-- ==============================================================================
-- CHITTORTECH QA LABORATORY MANAGEMENT SYSTEM — STEP 1: USER ROLES & SECURITY
-- Simple, single-plant 3-role foundation (tester, technical_manager, qa_manager).
-- Safe, additive, transactional. Preserves 100% of existing data.
-- Run manually in Supabase SQL Editor after review.
-- ==============================================================================

BEGIN;

-- 1. Authoritative User Role Assignments (1 row per auth.users account)
create table if not exists public.user_role_assignments (
  id uuid default gen_random_uuid() primary key,
  user_id text not null unique,
  email text not null,
  full_name text,
  role text not null default 'tester' check (role in ('tester', 'technical_manager', 'qa_manager')),
  is_active boolean not null default true,
  assigned_by text,
  assigned_reason text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

create index if not exists idx_user_role_assignments_email on public.user_role_assignments (lower(email));
create index if not exists idx_user_role_assignments_role on public.user_role_assignments (role, is_active);

-- 2. Automatically assign 'tester' to every new Supabase Auth user
create or replace function public.ct_auto_assign_tester_role()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  insert into public.user_role_assignments (
    user_id,
    email,
    full_name,
    role,
    is_active,
    assigned_by,
    assigned_reason
  )
  values (
    new.id::text,
    coalesce(lower(new.email), ''),
    coalesce(nullif(trim(new.raw_user_meta_data->>'full_name'), ''), split_part(coalesce(new.email, ''), '@', 1)),
    'tester',
    true,
    'system_auto_provision',
    'Default Tester role assigned automatically on account creation'
  )
  on conflict (user_id) do nothing;

  return new;
end;
$$;

drop trigger if exists trg_auth_user_auto_tester on auth.users;
create trigger trg_auth_user_auto_tester
  after insert on auth.users
  for each row execute function public.ct_auto_assign_tester_role();

-- 3. Seed existing Supabase Auth accounts with default 'tester' role (idempotent; no hardcoded emails)
insert into public.user_role_assignments (
  user_id,
  email,
  full_name,
  role,
  is_active,
  assigned_by,
  assigned_reason
)
select
  u.id::text,
  lower(u.email),
  coalesce(nullif(trim(u.raw_user_meta_data->>'full_name'), ''), split_part(u.email, '@', 1)),
  'tester',
  true,
  'step1_bootstrap',
  'Initial default Tester role assignment'
from auth.users u
where u.deleted_at is null
on conflict (user_id) do nothing;

-- 4. Protect user_role_assignments (users can read only their own row; server uses service_role)
alter table public.user_role_assignments enable row level security;
revoke all on public.user_role_assignments from anon;
revoke insert, update, delete, truncate on public.user_role_assignments from authenticated;
grant select on public.user_role_assignments to authenticated;
grant all on public.user_role_assignments to service_role;

drop policy if exists "Authenticated user reads own role assignment" on public.user_role_assignments;
create policy "Authenticated user reads own role assignment"
  on public.user_role_assignments
  for select
  to authenticated
  using (auth.uid()::text = user_id);

-- 5. Lock down anon PostgREST exposure on private tables (API routes use service_role)
do $$
declare
  private_tbl text;
begin
  foreach private_tbl in array array[
    'laboratory_records',
    'mechanical_test_records',
    'coal_test_records',
    'laboratory_audit_logs',
    'lab_equipment',
    'lab_documents',
    'lab_staff_competency',
    'support_tickets',
    'account_requests',
    'account_request_notifications_log',
    'demo_requests',
    'demo_request_notifications_log'
  ]
  loop
    if to_regclass('public.' || private_tbl) is not null then
      execute format('alter table public.%I enable row level security', private_tbl);
      execute format('revoke all on public.%I from anon', private_tbl);
      execute format('revoke insert, update, delete, truncate on public.%I from authenticated', private_tbl);
      execute format('grant all on public.%I to service_role', private_tbl);
    end if;
  end loop;
end $$;

notify pgrst, 'reload schema';

COMMIT;
