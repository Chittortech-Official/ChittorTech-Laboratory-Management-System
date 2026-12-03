-- ==============================================================================
-- CHITTORTECH QA LABORATORY MANAGEMENT SYSTEM — STEP 4.1: PARAMETER DEFECT TRACKING
-- Additive, idempotent, backward-compatible migration for structured return/defect
-- tracking on laboratory_records and laboratory_approval_events.
--
-- EXECUTION ORDER:
-- 1. Requires supabase/step4_laboratory_approval_migration.sql to be applied first.
-- 2. Execute this script manually in Supabase SQL Editor ONLY after review.
--
-- ROLLBACK CONSIDERATIONS:
-- - Dropping defect_details columns is non-destructive to core lab data, but removes
--   structured parameter tags (general return_remarks & snapshots remain intact).
-- - Restore the 9-arg ct_transition_lab_record_workflow from Step 4 if rolling back.
-- ==============================================================================

BEGIN;

alter table public.laboratory_records
  add column if not exists defect_details jsonb;

alter table public.laboratory_approval_events
  add column if not exists defect_details jsonb;

-- Drop prior 9-argument signature cleanly to avoid PostgREST overload ambiguity
drop function if exists public.ct_transition_lab_record_workflow(
  uuid, text, text, text, text, text, integer, text, text
);
drop function if exists public.ct_transition_lab_record_workflow(
  uuid, text, text, text, text, text, integer, text, text, jsonb
);

create or replace function public.ct_transition_lab_record_workflow(
  p_record_id uuid,
  p_action text,
  p_actor_id text,
  p_actor_name text,
  p_actor_role text,
  p_expected_status text default null,
  p_expected_revision integer default null,
  p_remarks text default null,
  p_actor_email text default null,
  p_defect_details jsonb default null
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
  if p_defect_details is not null and jsonb_typeof(p_defect_details) <> 'array' then
    return jsonb_build_object(
      'ok', false,
      'code', 'INVALID_DEFECT_DETAILS',
      'error', 'p_defect_details must be a JSON array when provided.'
    );
  end if;

  if p_expected_status is null or p_expected_revision is null then
    return jsonb_build_object(
      'ok', false,
      'code', 'CONCURRENCY_PARAMS_REQUIRED',
      'error', 'Expected workflow status and expected revision are mandatory for safe transitions.'
    );
  end if;

  if p_actor_id is null or trim(p_actor_id) = '' then
    return jsonb_build_object('ok', false, 'code', 'UNAUTHORIZED', 'error', 'Authenticated actor ID is required.');
  end if;

  select role, is_active
  into v_db_role, v_db_active
  from public.user_role_assignments
  where user_id = p_actor_id
  limit 1;

  if v_db_role is null then
    return jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'error', 'Actor role assignment not found in database.');
  end if;

  if v_db_active is false then
    return jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'error', 'Actor account is deactivated.');
  end if;

  if v_db_role is distinct from p_actor_role then
    return jsonb_build_object('ok', false, 'code', 'ROLE_MISMATCH', 'error', 'Actor role does not match authoritative database assignment.');
  end if;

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
    return jsonb_build_object('ok', false, 'code', 'LEGACY_RECORD', 'error', 'Historical legacy records cannot enter the Step 4 approval workflow.');
  end if;

  if v_rec.workflow_status is distinct from p_expected_status then
    return jsonb_build_object(
      'ok', false,
      'code', 'CONFLICT_STATUS',
      'error', 'Record status changed by another user. Refresh and try again.'
    );
  end if;

  if v_rec.revision_number is distinct from p_expected_revision then
    return jsonb_build_object(
      'ok', false,
      'code', 'STALE_REVISION',
      'error', 'Stale revision detected. Refresh and try again.'
    );
  end if;

  v_app_ref := coalesce(
    nullif(trim(v_rec.application_ref), ''),
    'APP-' || to_char(v_now at time zone 'Asia/Kolkata', 'YYYYMMDD') || '-' || upper(left(replace(v_rec.id::text, '-', ''), 6))
  );
  v_next_revision := v_rec.revision_number;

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
      defect_details = null,
      updated_at = v_now
    where id = p_record_id
    returning * into v_updated;

  elsif p_action = 'resubmit' then
    if v_db_role <> 'tester' or v_rec.user_id <> p_actor_id then
      return jsonb_build_object('ok', false, 'code', 'FORBIDDEN', 'error', 'Only the owning Tester can resubmit a returned record.');
    end if;
    if v_rec.workflow_status <> 'returned_for_correction' then
      return jsonb_build_object('ok', false, 'code', 'INVALID_TRANSITION', 'error', 'Only records returned for correction can be resubmitted.');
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
      tech_approved_revision = null,
      qa_approved_revision = null,
      defect_details = null,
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
      defect_details = null,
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
      defect_details = p_defect_details,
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
      defect_details = null,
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
      defect_details = p_defect_details,
      updated_at = v_now
    where id = p_record_id
    returning * into v_updated;

  else
    return jsonb_build_object('ok', false, 'code', 'UNKNOWN_ACTION', 'error', 'Unsupported workflow transition action.');
  end if;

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
    defect_details,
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
    case when p_action in ('tech_return', 'qa_return') then p_defect_details else null end,
    jsonb_build_object(
      'chemical', to_jsonb(v_updated),
      'mechanical', v_mech_snapshot,
      'coal', v_coal_snapshot
    ),
    v_now
  );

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

revoke all on function public.ct_transition_lab_record_workflow(uuid, text, text, text, text, text, integer, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.ct_transition_lab_record_workflow(uuid, text, text, text, text, text, integer, text, text, jsonb) to service_role;

notify pgrst, 'reload schema';

COMMIT;

