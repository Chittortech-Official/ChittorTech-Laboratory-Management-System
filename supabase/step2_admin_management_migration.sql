-- ==============================================================================
-- CHITTORTECH QA LABORATORY MANAGEMENT SYSTEM — STEP 2: ADMINISTRATION MODULE
-- Additive, transactional migration for Account Request provisioning tracking,
-- Role Upgrade Requests, Last-QA-Manager atomic protection, and Audit Actions.
-- Preserves 100% of existing data. Run manually in Supabase SQL Editor.
-- ==============================================================================

BEGIN;

-- 1. Extend public.account_requests with provisioning & reviewer tracking
alter table public.account_requests
  add column if not exists reviewed_by text,
  add column if not exists reviewed_by_name text,
  add column if not exists provisioned_user_id text,
  add column if not exists provisioning_status text not null default 'none';

alter table public.account_requests drop constraint if exists account_requests_provisioning_status_check;
alter table public.account_requests
  add constraint account_requests_provisioning_status_check
  check (provisioning_status in ('none', 'provisioning', 'invitation_sent', 'delivery_failed', 'existing_user', 'completed'));

create index if not exists idx_account_requests_created_at on public.account_requests (created_at desc);

-- 2. Create public.role_upgrade_requests (Administration review + Step 3 Profile form)
create table if not exists public.role_upgrade_requests (
  id uuid default gen_random_uuid() primary key,
  user_id text not null,
  email text not null,
  full_name text,
  existing_role text not null check (existing_role in ('tester', 'technical_manager', 'qa_manager')),
  requested_role text not null check (requested_role in ('tester', 'technical_manager', 'qa_manager')),
  reason text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  reviewed_by text,
  reviewed_by_name text,
  review_note text,
  reviewed_at timestamp with time zone,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  constraint chk_role_upgrade_different check (requested_role <> existing_role)
);

create unique index if not exists uq_role_upgrade_pending_user
  on public.role_upgrade_requests (user_id)
  where status = 'pending';

create index if not exists idx_role_upgrade_status_created
  on public.role_upgrade_requests (status, created_at desc);

alter table public.role_upgrade_requests enable row level security;
revoke all on public.role_upgrade_requests from anon;
revoke insert, update, delete, truncate on public.role_upgrade_requests from authenticated;
grant select on public.role_upgrade_requests to authenticated;
grant all on public.role_upgrade_requests to service_role;

drop policy if exists "Authenticated user reads own role upgrade requests" on public.role_upgrade_requests;
create policy "Authenticated user reads own role upgrade requests"
  on public.role_upgrade_requests
  for select
  to authenticated
  using (auth.uid()::text = user_id);

-- 3. Extend public.laboratory_audit_logs safely for administrative actions
alter table public.laboratory_audit_logs
  add column if not exists actor_role text;

do $$
declare
  v_allowed text[] := array[
    'CREATE', 'UPDATE', 'DELETE', 'RESTORE',
    'ACCOUNT_APPROVED', 'ACCOUNT_REJECTED', 'ACCOUNT_INVITE_RETRIED',
    'ROLE_ASSIGNED', 'USER_ACTIVATED', 'USER_DEACTIVATED',
    'ROLE_UPGRADE_REQUESTED', 'ROLE_UPGRADE_APPROVED', 'ROLE_UPGRADE_REJECTED'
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

-- 4. Atomic Last-QA-Manager Protection Trigger on public.user_role_assignments
create or replace function public.ct_protect_last_qa_manager()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_remaining integer;
begin
  if old.role = 'qa_manager' and old.is_active = true then
    if tg_op = 'DELETE'
       or new.role is distinct from 'qa_manager'
       or new.is_active is distinct from true then
      perform 1
      from public.user_role_assignments
      where role = 'qa_manager' and is_active = true
      for update;

      select count(*)
      into v_remaining
      from public.user_role_assignments
      where role = 'qa_manager'
        and is_active = true
        and id <> old.id;

      if v_remaining < 1 then
        raise exception 'LAST_QA_MANAGER_PROTECTED: Cannot demote or deactivate the last active QA Manager.'
          using errcode = '23514';
      end if;
    end if;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_protect_last_qa_manager on public.user_role_assignments;
create trigger trg_protect_last_qa_manager
  before update or delete on public.user_role_assignments
  for each row execute function public.ct_protect_last_qa_manager();

-- 5. Atomic Role-Upgrade Approval RPC (updates user role + request + audit log together)
create or replace function public.ct_approve_role_upgrade_request(
  p_request_id uuid,
  p_reviewer_id text,
  p_reviewer_name text,
  p_review_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_now timestamp with time zone := now();
  v_req public.role_upgrade_requests%rowtype;
  v_user public.user_role_assignments%rowtype;
  v_reviewer_active boolean;
begin
  select exists (
    select 1 from public.user_role_assignments
    where user_id = p_reviewer_id and role = 'qa_manager' and is_active = true
  ) into v_reviewer_active;

  if not v_reviewer_active then
    raise exception 'FORBIDDEN: Only an active QA Manager may approve role upgrades.'
      using errcode = '42501';
  end if;

  select * into v_req
  from public.role_upgrade_requests
  where id = p_request_id
  for update;

  if not found then
    raise exception 'NOT_FOUND: Role upgrade request not found.';
  end if;

  if v_req.status <> 'pending' then
    raise exception 'CONFLICT: Role upgrade request has already been processed (status=%).', v_req.status;
  end if;

  if v_req.user_id = p_reviewer_id then
    raise exception 'FORBIDDEN_SELF_APPROVAL: QA Manager cannot approve their own role upgrade request.'
      using errcode = '42501';
  end if;

  select * into v_user
  from public.user_role_assignments
  where user_id = v_req.user_id
  for update;

  if not found then
    raise exception 'NOT_FOUND: Target user role assignment does not exist.';
  end if;

  if v_user.is_active is distinct from true then
    raise exception 'CONFLICT: Cannot upgrade role for a deactivated user account.';
  end if;

  if v_user.role = v_req.requested_role then
    raise exception 'CONFLICT: User already holds the requested role (%).', v_req.requested_role;
  end if;

  update public.user_role_assignments
  set role = v_req.requested_role,
      assigned_by = p_reviewer_id,
      assigned_reason = coalesce(nullif(trim(p_review_note), ''), 'Approved role upgrade request: ' || v_req.reason),
      updated_at = v_now
  where user_id = v_req.user_id;

  update public.role_upgrade_requests
  set status = 'approved',
      reviewed_by = p_reviewer_id,
      reviewed_by_name = p_reviewer_name,
      review_note = nullif(trim(coalesce(p_review_note, '')), ''),
      reviewed_at = v_now,
      updated_at = v_now
  where id = p_request_id;

  insert into public.laboratory_audit_logs (
    record_id, sample_id, action, actor_role,
    changed_by_id, changed_by_name,
    old_values, new_values, reason
  ) values (
    p_request_id,
    v_user.email,
    'ROLE_UPGRADE_APPROVED',
    'qa_manager',
    p_reviewer_id,
    coalesce(nullif(trim(p_reviewer_name), ''), 'QA Manager'),
    jsonb_build_object('role', v_user.role, 'request_status', 'pending'),
    jsonb_build_object('role', v_req.requested_role, 'request_status', 'approved'),
    coalesce(nullif(trim(p_review_note), ''), 'Approved role upgrade from ' || v_user.role || ' to ' || v_req.requested_role)
  );

  return jsonb_build_object(
    'request_id', p_request_id,
    'user_id', v_req.user_id,
    'email', v_user.email,
    'previous_role', v_user.role,
    'new_role', v_req.requested_role,
    'status', 'approved'
  );
end;
$$;

revoke all on function public.ct_approve_role_upgrade_request(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.ct_approve_role_upgrade_request(uuid, text, text, text) to service_role;

notify pgrst, 'reload schema';

COMMIT;

