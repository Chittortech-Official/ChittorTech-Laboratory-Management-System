-- ChittorTech QA LIMS — QA Manager Exclusive Administrative Controls Migration
-- 1. Atomic Permanent Record Deletion RPC (with finalized/locked retention guard & minimal audit trail)
-- 2. Audit Log action constraint extension for PERMANENT_RECORD_DELETED & USER_FULL_NAME_UPDATED
--
-- IMPORTANT: Run this in Supabase SQL Editor after reviewing.
-- Does not alter existing laboratory calculation columns, RBAC roles, or historical approval event schemas.

-- 1. Extend laboratory_audit_logs action CHECK constraint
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
    'RECORD_FINALIZED', 'RECORD_LOCKED',
    'PERMANENT_RECORD_DELETED',
    'USER_FULL_NAME_UPDATED'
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

-- 2. Update finalized record protection trigger so only the authorized QA Manager permanent-delete RPC
--    (running inside a transaction-local set_config) can remove an eligible finalized/locked record.
create or replace function public.ct_protect_finalized_lab_record()
returns trigger
language plpgsql
as $$
begin
  if TG_OP = 'DELETE' then
    if current_setting('app.qa_permanent_delete_table', true) = TG_TABLE_NAME
       and current_setting('app.qa_permanent_delete_record_id', true) = old.id::text then
      return old;
    end if;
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

-- 3. Atomic Permanent Record Deletion RPC for QA Manager
create or replace function public.ct_permanently_delete_lab_record(
  p_record_id uuid,
  p_actor_id text,
  p_actor_name text,
  p_actor_email text,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor_role text;
  v_actor_active boolean;
  v_rec record;
  v_clean_reason text;
  v_deleted_events integer := 0;
begin
  v_clean_reason := trim(coalesce(p_reason, ''));
  if length(v_clean_reason) < 3 then
    raise exception 'REASON_REQUIRED: A valid permanent deletion reason is required.';
  end if;

  -- Verify actor is an active QA Manager in user_role_assignments
  select role, is_active
  into v_actor_role, v_actor_active
  from public.user_role_assignments
  where user_id::text = p_actor_id
  limit 1;

  if v_actor_role is distinct from 'qa_manager' or coalesce(v_actor_active, false) is false then
    raise exception 'FORBIDDEN_ROLE: Only an active QA Manager can permanently delete laboratory records.';
  end if;

  -- Lock target record for atomic deletion
  select
    id,
    application_ref,
    sample_id,
    category,
    test_date,
    shift,
    workflow_status,
    revision_number,
    is_locked,
    is_deleted,
    user_id,
    submitted_by_name,
    tech_reviewed_by_id,
    tech_reviewed_by_name,
    qa_reviewed_by_id,
    qa_reviewed_by_name,
    request_sample_id
  into v_rec
  from public.laboratory_records
  where id = p_record_id
  for update;

  if not found or coalesce(v_rec.is_deleted, false) = true then
    raise exception 'RECORD_NOT_FOUND: Laboratory record does not exist or has already been removed.';
  end if;

  -- Authorize transaction-local delete strictly for this exact table & record UUID
  perform set_config('app.qa_permanent_delete_table', 'laboratory_records', true);
  perform set_config('app.qa_permanent_delete_record_id', p_record_id::text, true);

  -- Delete dependent operational approval events for this record
  if to_regclass('public.laboratory_approval_events') is not null then
    delete from public.laboratory_approval_events
    where record_id = p_record_id;
    get diagnostics v_deleted_events = row_count;
  end if;

  -- Delete the laboratory record itself
  delete from public.laboratory_records
  where id = p_record_id;

  -- Clear authorization flags immediately after targeted DELETE
  perform set_config('app.qa_permanent_delete_table', '', true);
  perform set_config('app.qa_permanent_delete_record_id', '', true);

  -- Record minimal administrative deletion audit entry (no full test result payload)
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
      p_record_id,
      coalesce(v_rec.sample_id, v_rec.application_ref),
      'PERMANENT_RECORD_DELETED',
      'qa_manager',
      p_actor_id,
      coalesce(nullif(trim(p_actor_name), ''), 'QA Manager'),
      p_actor_email,
      jsonb_build_object(
        'application_ref', v_rec.application_ref,
        'sample_id', v_rec.sample_id,
        'category', v_rec.category,
        'test_date', v_rec.test_date,
        'shift', v_rec.shift,
        'workflow_status', v_rec.workflow_status,
        'revision_number', v_rec.revision_number,
        'was_locked', coalesce(v_rec.is_locked, false),
        'approval_events_removed', v_deleted_events
      ),
      jsonb_build_object('permanently_deleted', true),
      jsonb_build_array(
        jsonb_build_object(
          'field', 'permanently_deleted',
          'label', 'Permanent Deletion',
          'old_value', v_rec.workflow_status,
          'new_value', 'permanently_deleted'
        )
      ),
      v_clean_reason,
      now()
    );
  end if;

  return jsonb_build_object(
    'success', true,
    'deleted_id', v_rec.id,
    'application_ref', v_rec.application_ref,
    'sample_id', v_rec.sample_id,
    'category', v_rec.category,
    'workflow_status', v_rec.workflow_status,
    'approval_events_removed', v_deleted_events
  );
end;
$$;

revoke all on function public.ct_permanently_delete_lab_record(uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.ct_permanently_delete_lab_record(uuid, text, text, text, text) to service_role;

-- 4. Atomic Permanent Mechanical Record Deletion RPC for QA Manager
-- Preserves trg_protect_finalized_mech_record without disabling triggers or constraints.
create or replace function public.ct_permanently_delete_mech_record(
  p_record_id uuid,
  p_actor_id text,
  p_actor_name text,
  p_actor_email text,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor_role text;
  v_actor_active boolean;
  v_rec record;
  v_clean_reason text;
begin
  v_clean_reason := trim(coalesce(p_reason, ''));
  if length(v_clean_reason) < 3 then
    raise exception 'REASON_REQUIRED: A valid permanent deletion reason is required.';
  end if;

  -- Verify actor is an active QA Manager in user_role_assignments
  select role, is_active
  into v_actor_role, v_actor_active
  from public.user_role_assignments
  where user_id::text = p_actor_id
  limit 1;

  if v_actor_role is distinct from 'qa_manager' or coalesce(v_actor_active, false) is false then
    raise exception 'FORBIDDEN_ROLE: Only an active QA Manager can permanently delete mechanical records.';
  end if;

  -- Lock target mechanical record for atomic deletion
  select
    id,
    category,
    test_date,
    shift,
    workflow_status,
    revision_number,
    is_locked,
    is_deleted,
    linked_record_id,
    request_sample_id,
    request_id,
    coalesce(bench_observations->>'sampleCode', id::text) as sample_code
  into v_rec
  from public.mechanical_test_records
  where id = p_record_id
  for update;

  if not found or coalesce(v_rec.is_deleted, false) = true then
    raise exception 'RECORD_NOT_FOUND: Mechanical test record does not exist or has already been removed.';
  end if;

  -- Authorize transaction-local delete strictly for this exact table & record UUID
  perform set_config('app.qa_permanent_delete_table', 'mechanical_test_records', true);
  perform set_config('app.qa_permanent_delete_record_id', p_record_id::text, true);

  delete from public.mechanical_test_records
  where id = p_record_id;

  -- Clear authorization flags immediately after targeted DELETE
  perform set_config('app.qa_permanent_delete_table', '', true);
  perform set_config('app.qa_permanent_delete_record_id', '', true);

  -- Record minimal administrative deletion audit entry (no full test result payload)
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
      p_record_id,
      v_rec.sample_code,
      'PERMANENT_RECORD_DELETED',
      'qa_manager',
      p_actor_id,
      coalesce(nullif(trim(p_actor_name), ''), 'QA Manager'),
      p_actor_email,
      jsonb_build_object(
        'source_table', 'mechanical_test_records',
        'sample_code', v_rec.sample_code,
        'category', v_rec.category,
        'test_date', v_rec.test_date,
        'shift', v_rec.shift,
        'workflow_status', v_rec.workflow_status,
        'revision_number', v_rec.revision_number,
        'was_locked', coalesce(v_rec.is_locked, false),
        'linked_record_id', v_rec.linked_record_id
      ),
      jsonb_build_object('permanently_deleted', true),
      jsonb_build_array(
        jsonb_build_object(
          'field', 'permanently_deleted',
          'label', 'Permanent Mechanical Record Deletion',
          'old_value', v_rec.workflow_status,
          'new_value', 'permanently_deleted'
        )
      ),
      v_clean_reason,
      now()
    );
  end if;

  return jsonb_build_object(
    'success', true,
    'deleted_id', v_rec.id,
    'sample_code', v_rec.sample_code,
    'category', v_rec.category,
    'workflow_status', v_rec.workflow_status
  );
end;
$$;

revoke all on function public.ct_permanently_delete_mech_record(uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.ct_permanently_delete_mech_record(uuid, text, text, text, text) to service_role;

