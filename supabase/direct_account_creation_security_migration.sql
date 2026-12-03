-- ChittorTech QA LIMS — Direct Account Creation Security & Distributed Idempotency Migration
-- 1. Authoritative organizations -> plants -> laboratories hierarchy tables
-- 2. Foreign-key bound organization_id, plant_id, laboratory_id, and server-controlled can_create_qa_manager on user_role_assignments
-- 3. Distributed DB-backed provisioning claim table (multi-instance Vercel safe)
--
-- IMPORTANT: Execute in Supabase SQL Editor after review. Preserves all existing laboratory records and users.

BEGIN;

-- 1. Authoritative Organization -> Plant -> Laboratory Hierarchy Tables
create table if not exists public.organizations (
  id text primary key,
  name text not null,
  is_active boolean not null default true,
  created_at timestamp with time zone not null default now()
);

create table if not exists public.plants (
  id text primary key,
  organization_id text not null references public.organizations(id) on delete restrict,
  name text not null,
  is_active boolean not null default true,
  created_at timestamp with time zone not null default now()
);

create table if not exists public.laboratories (
  id text primary key,
  plant_id text not null references public.plants(id) on delete restrict,
  organization_id text not null references public.organizations(id) on delete restrict,
  name text not null,
  is_active boolean not null default true,
  created_at timestamp with time zone not null default now()
);

alter table public.organizations enable row level security;
alter table public.plants enable row level security;
alter table public.laboratories enable row level security;
revoke all on public.organizations, public.plants, public.laboratories from public, anon, authenticated;
grant select on public.organizations, public.plants, public.laboratories to service_role;

insert into public.organizations (id, name, is_active)
values ('org_chittortech', 'ChittorTech', true)
on conflict (id) do nothing;

insert into public.plants (id, organization_id, name, is_active)
values ('plant_chittortech', 'org_chittortech', 'ChittorTech Plant', true)
on conflict (id) do nothing;

insert into public.laboratories (id, plant_id, organization_id, name, is_active)
values ('lab_chittortech_qa', 'plant_chittortech', 'org_chittortech', 'ChittorTech QA Laboratory', true)
on conflict (id) do nothing;

-- 2. Add authoritative scope & server-controlled delegation columns to public.user_role_assignments
alter table public.user_role_assignments
  add column if not exists organization_id text references public.organizations(id) on delete restrict,
  add column if not exists plant_id text references public.plants(id) on delete restrict,
  add column if not exists laboratory_id text references public.laboratories(id) on delete restrict,
  add column if not exists can_create_qa_manager boolean not null default false;

-- Backfill existing active assignments so verified existing QA Manager / users have explicit DB scope
update public.user_role_assignments
set
  organization_id = coalesce(nullif(trim(organization_id), ''), 'org_chittortech'),
  plant_id = coalesce(nullif(trim(plant_id), ''), 'plant_chittortech'),
  laboratory_id = coalesce(nullif(trim(laboratory_id), ''), 'lab_chittortech_qa')
where organization_id is null
   or plant_id is null
   or laboratory_id is null;

-- Enforce non-empty email uniqueness in user_role_assignments
create unique index if not exists idx_user_role_assignments_email_unique
  on public.user_role_assignments (lower(email))
  where email is not null;

-- 3. Distributed provisioning claim table for multi-instance idempotency & concurrency control
create table if not exists public.admin_account_provisioning_claims (
  email text primary key,
  status text not null check (status in ('claiming', 'completed')),
  provisioned_user_id text,
  created_by text not null,
  organization_id text not null references public.organizations(id) on delete restrict,
  plant_id text not null references public.plants(id) on delete restrict,
  laboratory_id text not null references public.laboratories(id) on delete restrict,
  created_at timestamp with time zone not null default now(),
  updated_at timestamp with time zone not null default now(),
  expires_at timestamp with time zone not null default (now() + interval '5 minutes')
);

alter table public.admin_account_provisioning_claims enable row level security;
revoke all on public.admin_account_provisioning_claims from public, anon, authenticated;
grant select, insert, update, delete on public.admin_account_provisioning_claims to service_role;

COMMIT;
