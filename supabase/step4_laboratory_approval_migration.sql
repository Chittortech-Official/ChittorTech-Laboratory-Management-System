-- ==============================================================================
-- CHITTORTECH QA LABORATORY MANAGEMENT SYSTEM — STEP 4: THREE-LEVEL APPROVAL
-- Workflow: Tester -> Technical Manager -> QA Manager -> Finalized & Locked
--
-- IMPORTANT:
-- - Additive, idempotent, transactional. Preserves 100% of historical records.
-- - Marks pre-existing Chemical, Mechanical, and Coal records as 'legacy'
--   ONLY on initial Step 4 migration (safe to re-run without affecting drafts).
-- - Enforces finalized record locking at the database trigger level across
--   laboratory_records, mechanical_test_records, and coal_test_records.
-- - Validates actor existence, active status, and authoritative DB role inside
--   the atomic workflow RPC, and records approval events + audit logs atomically.
-- - Does NOT create new RLS policies.
-- - Execute manually in Supabase SQL Editor ONLY after founder authorization.
-- ==============================================================================

BEGIN;

-- 1. Extend public.laboratory_records, mechanical_test_records, coal_test_records
do $$
declare
  v_had_chem_wf boolean;
  v_had_mech_wf boolean;
  v_had_coal_wf boolean;
begin
  select exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'laboratory_records' and column_name = 'workflow_status'
  ) into v_had_chem_wf;

  alter table public.laboratory_records
    add column if not exists workflow_status text not null default 'draft',
    add column if not exists revision_number integer not null default 1,
    add column if not exists application_ref text,
    add column if not exists submitted_by_id text,
    add column if not exists submitted_by_name text,
    add column if not exists submitted_at timestamp with time zone,
    add column if not exists tech_reviewed_by_id text,
    add column if not exists tech_reviewed_by_name text,
    add column if not exists tech_reviewed_at timestamp with time zone,
    add column if not exists tech_remarks text,
    add column if not exists tech_approved_revision integer,
    add column if not exists qa_reviewed_by_id text,
    add column if not exists qa_reviewed_by_name text,
    add column if not exists qa_reviewed_at timestamp with time zone,
    add column if not exists qa_remarks text,
    add column if not exists qa_approved_revision integer,
    add column if not exists returned_by_id text,
    add column if not exists returned_by_name text,
    add column if not exists returned_by_role text,
    add column if not exists returned_at timestamp with time zone,
    add column if not exists return_remarks text,
    add column if not exists finalized_at timestamp with time zone,
    add column if not exists is_locked boolean not null default false;

  if not v_had_chem_wf then
    update public.laboratory_records
    set workflow_status = 'legacy'
    where workflow_status = 'draft' and submitted_at is null;
  end if;

  if to_regclass('public.mechanical_test_records') is not null then
    select exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'mechanical_test_records' and column_name = 'workflow_status'
    ) into v_had_mech_wf;

    alter table public.mechanical_test_records
      add column if not exists linked_record_id uuid references public.laboratory_records(id) on delete set null,
      add column if not exists workflow_status text not null default 'draft',
      add column if not exists revision_number integer not null default 1,
      add column if not exists finalized_at timestamp with time zone,
      add column if not exists is_locked boolean not null default false;

    create index if not exists idx_mech_records_linked_record
      on public.mechanical_test_records (linked_record_id);

    if not v_had_mech_wf then
      update public.mechanical_test_records
      set workflow_status = 'legacy'
      where workflow_status = 'draft';
    end if;
  end if;

  if to_regclass('public.coal_test_records') is not null then
    select exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'coal_test_records' and column_name = 'workflow_status'
    ) into v_had_coal_wf;

    alter table public.coal_test_records
      add column if not exists linked_record_id uuid references public.laboratory_records(id) on delete set null,
      add column if not exists workflow_status text not null default 'draft',
      add column if not exists revision_number integer not null default 1,
      add column if not exists finalized_at timestamp with time zone,
      add column if not exists is_locked boolean not null default false;

    create index if not exists idx_coal_records_linked_record
      on public.coal_test_records (linked_record_id);

    if not v_had_coal_wf then
      update public.coal_test_records
      set workflow_status = 'legacy'
      where workflow_status = 'draft';
    end if;
  end if;
end $$;

-- Ensure valid workflow_status and revision_number constraints
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'laboratory_records_workflow_status_check'
      and conrelid = 'public.laboratory_records'::regclass
  ) then
    alter table public.laboratory_records
      add constraint laboratory_records_workflow_status_check
      check (workflow_status in (
        'draft',
        'pending_technical_review',
        'pending_qa_approval',
        'returned_for_correction',
        'finalized',
        'legacy'
      ));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'laboratory_records_revision_number_check'
      and conrelid = 'public.laboratory_records'::regclass
  ) then
    alter table public.laboratory_records
      add constraint laboratory_records_revision_number_check
      check (revision_number >= 1);
  end if;
end $$;

create index if not exists idx_lab_records_workflow_status
  on public.laboratory_records (workflow_status);
create index if not exists idx_lab_records_user_workflow
  on public.laboratory_records (user_id, workflow_status);
create index if not exists idx_lab_records_date_workflow
  on public.laboratory_records (test_date desc, workflow_status);

-- 2. Immutable Approval & Revision Event History Table
create table if not exists public.laboratory_approval_events (
  id uuid default gen_random_uuid() primary key,
  record_id uuid not null references public.laboratory_records(id) on delete restrict,
  application_ref text,
  sample_id text,
  revision_number integer not null default 1,
  event_type text not null check (event_type in (
    'DRAFT_CREATED',
    'DRAFT_UPDATED',
    'SUBMITTED',
    'TECH_APPROVED',
    'TECH_RETURNED',
    'QA_APPROVED',
    'QA_RETURNED',
    'CORRECTED',
    'RESUBMITTED',
    'FINALIZED_LOCKED'
  )),
  actor_id text not null,
  actor_name text not null,
  actor_role text not null,
  previous_status text,
  new_status text not null,
  remarks text,
  snapshot jsonb,
  created_at timestamp with time zone not null default now()
);

create index if not exists idx_lab_approval_events_record_created
  on public.laboratory_approval_events (record_id, created_at asc);
create index if not exists idx_lab_approval_events_actor
  on public.laboratory_approval_events (actor_id);

-- Default-deny PostgREST access for anon/authenticated (no new RLS policies created)
alter table public.laboratory_approval_events enable row level security;
revoke all on public.laboratory_approval_events from public, anon, authenticated;
grant select, insert on public.laboratory_approval_events to service_role;

-- 3. Database-Level Finalized Record Locking Trigger (Chemical, Mechanical, Coal)
create or replace function public.ct_protect_finalized_lab_record()
returns trigger
language plpgsql
as $$
begin
  if TG_OP = 'DELETE' then
    if old.is_locked = true or old.workflow_status = 'finalized' then
      raise exception 'Finalized and locked laboratory records cannot be deleted.';
    end if;
    return old;
  end if;

  if TG_OP = 'UPDATE' then
    if old.is_locked = true or old.workflow_status = 'finalized' then
      raise exception 'Finalized and locked laboratory records cannot be modified.';
    end if;
    return new;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_protect_finalized_lab_record on public.laboratory_records;
create trigger trg_protect_finalized_lab_record
  before update or delete on public.laboratory_records
  for each row execute function public.ct_protect_finalized_lab_record();

do $$
begin
  if to_regclass('public.mechanical_test_records') is not null then
    drop trigger if exists trg_protect_finalized_mech_record on public.mechanical_test_records;
    create trigger trg_protect_finalized_mech_record
      before update or delete on public.mechanical_test_records
      for each row execute function public.ct_protect_finalized_lab_record();
  end if;

  if to_regclass('public.coal_test_records') is not null then
    drop trigger if exists trg_protect_finalized_coal_record on public.coal_test_records;
    create trigger trg_protect_finalized_coal_record
      before update or delete on public.coal_test_records
      for each row execute function public.ct_protect_finalized_lab_record();
  end if;
end $$;

-- 4. Extend laboratory_audit_logs action CHECK constraint for Step 4 events
do $$
declare
  v_allowed text[] := array[
    'CREATE', 'UPDATE', 'DELETE', 'RESTORE',
    'ACCOUNT_APPROVED', 'ACCOUNT_REJECTED', 'ACCOUNT_INVITE_RETRIED',
    'ROLE_ASSIGNED', 'USER_ACTIVATED', 'USER_DEACTIVATED',
    'ROLE_UPGRADE_REQUESTED', 'ROLE_UPGRADE_APPROVED', 'ROLE_UPGRADE_REJECTED',
    'PASSWORD_RESET_INITIATED', 'PASSWORD_UPDATED',
    'DRAFT_CREATED', 'RECORD_SUBMITTED',
    'TECH_APPROVED', 'TECH_RETURNED',
    'QA_APPROVED', 'QA_RETURNED',
    'RECORD_CORRECTED', 'RECORD_RESUBMITTED',
    'RECORD_FINALIZED', 'RECORD_LOCKED'
  ];
  v_extra text[];
  v_sql text;
begin
  select array_agg(distinct action)
  into v_extra
  from public.laboratory_audit_logs
  where action is not null and not (action = any(v_allowed));

  if v_extra is not null then
    v_allowed := v_allowed || v_extra;
  end if;

  alter table public.laboratory_audit_logs
    drop constraint if exists laboratory_audit_logs_action_check;

  v_sql := format(
    'alter table public.laboratory_audit_logs add constraint laboratory_audit_logs_action_check check (action = any(%L::text[]))',
    v_allowed
  );
  execute v_sql;
end $$;

-- 5. Atomic Workflow State-Transition RPC
--    Validates actor identity, active status & authoritative DB role from user_role_assignments,
--    locks row via FOR UPDATE, updates chemical/mechanical status, and atomically writes
--    both laboratory_approval_events and laboratory_audit_logs in the same transaction.
drop function if exists public.ct_transition_lab_record_workflow(uuid, text, text, text, text, text, integer, text);
create or replace function public.ct_transition_lab_record_workflow(
  p_record_id uuid,
  p_action text,
  p_actor_id text,
  p_actor_name text,
  p_actor_role text,
  p_expected_status text default null,
  p_expected_revision integer default null,
  p_remarks text default null,
  p_actor_email text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_now timestamp with time zone := now();
  v_db_role text;
  v_db_active boolean;
  v_rec public.laboratory_records%rowtype;
  v_updated public.laboratory_records%rowtype;
  v_next_status text;
  v_next_revision integer;
  v_event_type text;
  v_audit_action text;
  v_app_ref text;
  v_clean_remarks text := nullif(trim(coalesce(p_remarks, '')), '');
  v_mech_snapshot jsonb := '[]'::jsonb;
  v_coal_snapshot jsonb := '[]'::jsonb;
begin
  if p_expected_status is null or p_expected_revision is null then
    return jsonb_build_object(
      'ok', false,
      'code', 'CONCURRENCY_PARAMS_REQUIRED',
      'error', 'Expected workflow status and expected revision are mandatory for safe transitions.'
    );
  end if;
  -- Verify acting user identity, active status, and authoritative role inside trusted DB path
  select role, is_active
  into v_db_role, v_db_active
  from public.user_role_assignments
  where user_id = p_actor_id;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'UNAUTHORIZED_ACTOR', 'error', 'Acting user does not have an authoritative role assignment.');
  end if;

  if v_db_active is distinct from true then
    return jsonb_build_object('ok', false, 'code', 'ACCOUNT_DEACTIVATED', 'error', 'Deactivated users cannot perform laboratory workflow actions.');
  end if;

  if p_actor_role is not null and v_db_role <> p_actor_role then
    return jsonb_build_object('ok', false, 'code', 'ROLE_MISMATCH', 'error', 'Acting role does not match current authoritative database role.');
  end if;

  -- Lock target row to prevent concurrent conflicting transitions
  select * into v_rec
  from public.laboratory_records
  where id = p_record_id
  for update;

  if not found or v_rec.is_deleted = true then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'error', 'Laboratory record not found.');
  end if;

  if v_rec.is_locked = true or v_rec.workflow_status = 'finalized' then
    return jsonb_build_object('ok', false, 'code', 'RECORD_LOCKED', 'error', 'This laboratory record is finalized and locked.');
  end if;

  if v_rec.workflow_status = 'legacy' then
    return jsonb_build_object('ok', false, 'code', 'LEGACY_RECORD', 'error', 'Historical legacy records cannot be transitioned through the Step 4 approval workflow.');
  end if;

  if p_expected_status is not null and v_rec.workflow_status <> p_expected_status then
    return jsonb_build_object(
      'ok', false,
      'code', 'CONFLICT_STATUS',
      'error', format('Record status has changed to "%s". Please refresh and try again.', v_rec.workflow_status)
    );
  end if;

  if p_expected_revision is not null and v_rec.revision_number <> p_expected_revision then
    return jsonb_build_object(
      'ok', false,
      'code', 'STALE_REVISION',
      'error', format('Stale revision: record is now at revision %s.', v_rec.revision_number)
    );
  end if;

  v_next_revision := v_rec.revision_number;
  v_app_ref := coalesce(
    nullif(trim(v_rec.application_ref), ''),
    'APP-' || to_char(v_now at time zone 'Asia/Kolkata', 'YYYYMMDD') || '-' || upper(substr(replace(v_rec.id::text, '-', ''), 1, 6))
  );

  if p_action = 'submit' then
    if v_db_role <> 'tester' or v_rec.user_id <> p_actor_id then
      return jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'error', 'Only the owning Tester can submit this draft.');
    end if;
    if v_rec.workflow_status <> 'draft' then
      return jsonb_build_object('ok', false, 'code', 'INVALID_TRANSITION', 'error', 'Only Draft records can be submitted.');
    end if;

    v_next_status := 'pending_technical_review';
    v_event_type := 'SUBMITTED';
    v_audit_action := 'RECORD_SUBMITTED';

    update public.laboratory_records
    set
      workflow_status = v_next_status,
      application_ref = v_app_ref,
      submitted_by_id = p_actor_id,
      submitted_by_name = p_actor_name,
      submitted_at = v_now,
      tech_approved_revision = null,
      qa_approved_revision = null,
      updated_at = v_now
    where id = p_record_id
    returning * into v_updated;

  elsif p_action = 'resubmit' then
    if v_db_role <> 'tester' or v_rec.user_id <> p_actor_id then
      return jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'error', 'Only the owning Tester can resubmit this returned record.');
    end if;
    if v_rec.workflow_status <> 'returned_for_correction' then
      return jsonb_build_object('ok', false, 'code', 'INVALID_TRANSITION', 'error', 'Only Returned records can be resubmitted.');
    end if;

    v_next_status := 'pending_technical_review';
    v_next_revision := v_rec.revision_number + 1;
    v_event_type := 'RESUBMITTED';
    v_audit_action := 'RECORD_RESUBMITTED';

    update public.laboratory_records
    set
      workflow_status = v_next_status,
      revision_number = v_next_revision,
      application_ref = v_app_ref,
      submitted_by_id = p_actor_id,
      submitted_by_name = p_actor_name,
      submitted_at = v_now,
      -- Clear previous revision's current-cycle reviewer fields (full history remains in laboratory_approval_events)
      tech_reviewed_by_id = null,
      tech_reviewed_by_name = null,
      tech_reviewed_at = null,
      tech_remarks = null,
      tech_approved_revision = null,
      qa_reviewed_by_id = null,
      qa_reviewed_by_name = null,
      qa_reviewed_at = null,
      qa_remarks = null,
      qa_approved_revision = null,
      updated_at = v_now
    where id = p_record_id
    returning * into v_updated;

  elsif p_action = 'tech_approve' then
    if v_db_role <> 'technical_manager' then
      return jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'error', 'Only Technical Managers can perform technical approval.');
    end if;
    if v_rec.user_id = p_actor_id then
      return jsonb_build_object('ok', false, 'code', 'SELF_APPROVAL', 'error', 'You cannot approve your own laboratory submission.');
    end if;
    if v_rec.workflow_status <> 'pending_technical_review' then
      return jsonb_build_object('ok', false, 'code', 'INVALID_TRANSITION', 'error', 'Record is not awaiting technical review.');
    end if;

    v_next_status := 'pending_qa_approval';
    v_event_type := 'TECH_APPROVED';
    v_audit_action := 'TECH_APPROVED';

    update public.laboratory_records
    set
      workflow_status = v_next_status,
      tech_reviewed_by_id = p_actor_id,
      tech_reviewed_by_name = p_actor_name,
      tech_reviewed_at = v_now,
      tech_remarks = v_clean_remarks,
      tech_approved_revision = v_rec.revision_number,
      updated_at = v_now
    where id = p_record_id
    returning * into v_updated;

  elsif p_action = 'tech_return' then
    if v_db_role <> 'technical_manager' then
      return jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'error', 'Only Technical Managers can return records at technical review.');
    end if;
    if v_rec.workflow_status <> 'pending_technical_review' then
      return jsonb_build_object('ok', false, 'code', 'INVALID_TRANSITION', 'error', 'Record is not awaiting technical review.');
    end if;
    if v_clean_remarks is null or length(v_clean_remarks) < 3 then
      return jsonb_build_object('ok', false, 'code', 'REMARKS_REQUIRED', 'error', 'Mandatory correction remarks (min 3 characters) are required.');
    end if;

    v_next_status := 'returned_for_correction';
    v_event_type := 'TECH_RETURNED';
    v_audit_action := 'TECH_RETURNED';

    update public.laboratory_records
    set
      workflow_status = v_next_status,
      tech_reviewed_by_id = p_actor_id,
      tech_reviewed_by_name = p_actor_name,
      tech_reviewed_at = v_now,
      tech_remarks = v_clean_remarks,
      tech_approved_revision = null,
      qa_approved_revision = null,
      returned_by_id = p_actor_id,
      returned_by_name = p_actor_name,
      returned_by_role = v_db_role,
      returned_at = v_now,
      return_remarks = v_clean_remarks,
      updated_at = v_now
    where id = p_record_id
    returning * into v_updated;

  elsif p_action = 'qa_approve' then
    if v_db_role <> 'qa_manager' then
      return jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'error', 'Only QA Managers can perform final approval.');
    end if;
    if v_rec.user_id = p_actor_id then
      return jsonb_build_object('ok', false, 'code', 'SELF_APPROVAL', 'error', 'You cannot approve your own laboratory submission.');
    end if;
    if v_rec.workflow_status <> 'pending_qa_approval' then
      return jsonb_build_object('ok', false, 'code', 'INVALID_TRANSITION', 'error', 'Record must complete technical review before QA approval.');
    end if;
    if v_rec.tech_approved_revision is distinct from v_rec.revision_number then
      return jsonb_build_object('ok', false, 'code', 'STALE_TECH_APPROVAL', 'error', 'Technical approval does not match the current record revision.');
    end if;
    if v_rec.tech_reviewed_by_id = p_actor_id then
      return jsonb_build_object('ok', false, 'code', 'SAME_APPROVER', 'error', 'The same individual cannot perform both technical and final QA approval for the same revision.');
    end if;

    v_next_status := 'finalized';
    v_event_type := 'FINALIZED_LOCKED';
    v_audit_action := 'RECORD_FINALIZED';

    update public.laboratory_records
    set
      workflow_status = v_next_status,
      qa_reviewed_by_id = p_actor_id,
      qa_reviewed_by_name = p_actor_name,
      qa_reviewed_at = v_now,
      qa_remarks = v_clean_remarks,
      qa_approved_revision = v_rec.revision_number,
      finalized_at = v_now,
      is_locked = true,
      updated_at = v_now
    where id = p_record_id
    returning * into v_updated;

  elsif p_action = 'qa_return' then
    if v_db_role <> 'qa_manager' then
      return jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'error', 'Only QA Managers can return records at final approval.');
    end if;
    if v_rec.workflow_status <> 'pending_qa_approval' then
      return jsonb_build_object('ok', false, 'code', 'INVALID_TRANSITION', 'error', 'Record is not awaiting QA approval.');
    end if;
    if v_clean_remarks is null or length(v_clean_remarks) < 3 then
      return jsonb_build_object('ok', false, 'code', 'REMARKS_REQUIRED', 'error', 'Mandatory correction remarks (min 3 characters) are required.');
    end if;

    v_next_status := 'returned_for_correction';
    v_event_type := 'QA_RETURNED';
    v_audit_action := 'QA_RETURNED';

    update public.laboratory_records
    set
      workflow_status = v_next_status,
      qa_reviewed_by_id = p_actor_id,
      qa_reviewed_by_name = p_actor_name,
      qa_reviewed_at = v_now,
      qa_remarks = v_clean_remarks,
      tech_approved_revision = null,
      qa_approved_revision = null,
      returned_by_id = p_actor_id,
      returned_by_name = p_actor_name,
      returned_by_role = v_db_role,
      returned_at = v_now,
      return_remarks = v_clean_remarks,
      updated_at = v_now
    where id = p_record_id
    returning * into v_updated;

  else
    return jsonb_build_object('ok', false, 'code', 'UNKNOWN_ACTION', 'error', 'Unsupported workflow transition action.');
  end if;

  -- Synchronize strictly linked mechanical_test_records and coal_test_records via linked_record_id
  if to_regclass('public.mechanical_test_records') is not null then
    update public.mechanical_test_records
    set
      workflow_status = v_next_status,
      revision_number = v_next_revision,
      finalized_at = case when v_next_status = 'finalized' then v_now else finalized_at end,
      is_locked = (v_next_status = 'finalized'),
      updated_at = v_now
    where linked_record_id = v_rec.id
      and is_deleted = false
      and is_locked = false
      and workflow_status <> 'legacy';

    select coalesce(jsonb_agg(to_jsonb(m)), '[]'::jsonb)
    into v_mech_snapshot
    from public.mechanical_test_records m
    where m.linked_record_id = v_rec.id and m.is_deleted = false;
  end if;

  if to_regclass('public.coal_test_records') is not null then
    update public.coal_test_records
    set
      workflow_status = v_next_status,
      revision_number = v_next_revision,
      finalized_at = case when v_next_status = 'finalized' then v_now else finalized_at end,
      is_locked = (v_next_status = 'finalized'),
      updated_at = v_now
    where linked_record_id = v_rec.id
      and is_deleted = false
      and is_locked = false
      and workflow_status <> 'legacy';

    select coalesce(jsonb_agg(to_jsonb(c)), '[]'::jsonb)
    into v_coal_snapshot
    from public.coal_test_records c
    where c.linked_record_id = v_rec.id and c.is_deleted = false;
  end if;

  -- Append immutable approval event with complete measurement snapshot (Chemical + Mechanical + Coal)
  insert into public.laboratory_approval_events (
    record_id,
    application_ref,
    sample_id,
    revision_number,
    event_type,
    actor_id,
    actor_name,
    actor_role,
    previous_status,
    new_status,
    remarks,
    snapshot,
    created_at
  ) values (
    v_updated.id,
    v_updated.application_ref,
    v_updated.sample_id,
    v_updated.revision_number,
    v_event_type,
    p_actor_id,
    p_actor_name,
    v_db_role,
    v_rec.workflow_status,
    v_next_status,
    v_clean_remarks,
    jsonb_build_object(
      'chemical', to_jsonb(v_updated),
      'mechanical', v_mech_snapshot,
      'coal', v_coal_snapshot
    ),
    v_now
  );

  -- Append immutable NABL audit log atomically in the same transaction
  if to_regclass('public.laboratory_audit_logs') is not null then
    insert into public.laboratory_audit_logs (
      record_id,
      sample_id,
      action,
      actor_role,
      changed_by_id,
      changed_by_name,
      changed_by_email,
      old_values,
      new_values,
      changed_fields,
      reason,
      created_at
    ) values (
      v_updated.id,
      v_updated.sample_id,
      v_audit_action,
      v_db_role,
      p_actor_id,
      p_actor_name,
      p_actor_email,
      jsonb_build_object('workflow_status', v_rec.workflow_status, 'revision_number', v_rec.revision_number),
      jsonb_build_object('workflow_status', v_updated.workflow_status, 'revision_number', v_updated.revision_number, 'is_locked', v_updated.is_locked),
      null,
      coalesce(v_clean_remarks, 'Workflow transition: ' || p_action),
      v_now
    );
  end if;

  return jsonb_build_object(
    'ok', true,
    'eventType', v_event_type,
    'previousStatus', v_rec.workflow_status,
    'newStatus', v_next_status,
    'record', to_jsonb(v_updated)
  );
end;
$$;

revoke all on function public.ct_transition_lab_record_workflow(uuid, text, text, text, text, text, integer, text, text) from public, anon, authenticated;
grant execute on function public.ct_transition_lab_record_workflow(uuid, text, text, text, text, text, integer, text, text) to service_role;

notify pgrst, 'reload schema';

COMMIT;
