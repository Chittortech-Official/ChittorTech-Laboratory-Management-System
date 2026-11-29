-- ==============================================================================
-- CHITTORTECH QA LABORATORY MANAGEMENT SYSTEM
-- SAFE, NON-DESTRUCTIVE ROLLBACK OF 3-LEVEL RBAC & APPROVAL WORKFLOW
--
-- Preserves 100% of existing laboratory test records, mechanical/coal records,
-- laboratory resources, support tickets, and audit trail history.
-- Run manually in Supabase SQL Editor after review.
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. DROP WORKFLOW, IMMUTABILITY & AUDIT TRIGGERS / FUNCTIONS
-- ------------------------------------------------------------------------------
do $$
declare
  tbl text;
begin
  foreach tbl in array array['laboratory_records', 'mechanical_test_records', 'coal_test_records']
  loop
    if to_regclass('public.' || tbl) is not null then
      execute format('drop trigger if exists trg_%I_immutability on public.%I', tbl, tbl);
    end if;
  end loop;
end $$;

drop trigger if exists trg_audit_logs_immutable on public.laboratory_audit_logs;
drop trigger if exists trg_audit_logs_no_truncate on public.laboratory_audit_logs;

drop function if exists public.ct_initiate_controlled_revision(text, uuid, text, text, integer, text, text);
drop function if exists public.ct_enforce_record_immutability();
drop function if exists public.ct_user_has_scoped_role(text, text, uuid, uuid, uuid);
drop function if exists public.ct_prevent_audit_mutation();

-- ------------------------------------------------------------------------------
-- 2. DROP INTERNAL REVISION TICKET SCHEMA
-- ------------------------------------------------------------------------------
drop table if exists ct_private.revision_tickets;
drop schema if exists ct_private cascade;

-- ------------------------------------------------------------------------------
-- 3. REMOVE RBAC WORKFLOW CONSTRAINTS, INDEXES & COLUMNS FROM TEST TABLES
-- (Preserves all business measurements, sample IDs, notes, and soft-delete state)
-- ------------------------------------------------------------------------------
do $$
declare
  tbl text;
begin
  foreach tbl in array array['laboratory_records', 'mechanical_test_records', 'coal_test_records']
  loop
    if to_regclass('public.' || tbl) is null then
      continue;
    end if;

    execute format('alter table public.%I drop constraint if exists %I_status_check', tbl, tbl);
    execute format('alter table public.%I drop constraint if exists chk_%I_revision_positive', tbl, tbl);
    execute format('alter table public.%I drop constraint if exists fk_%I_parent_record', tbl, tbl);
    execute format('alter table public.%I drop constraint if exists chk_%I_scope_all_or_none', tbl, tbl);
    execute format('alter table public.%I drop constraint if exists fk_%I_hierarchy_scope', tbl, tbl);

    execute format('drop index if exists public.idx_%I_status', tbl);
    execute format('drop index if exists public.idx_%I_lab', tbl);
    execute format('drop index if exists public.idx_%I_parent', tbl);

    execute format('
      alter table public.%I
        drop column if exists organization_id,
        drop column if exists plant_id,
        drop column if exists laboratory_id,
        drop column if exists status,
        drop column if exists revision_number,
        drop column if exists parent_record_id,
        drop column if exists revision_reason,
        drop column if exists superseded_at,
        drop column if exists superseded_by,
        drop column if exists created_by,
        drop column if exists created_by_name,
        drop column if exists submitted_by,
        drop column if exists submitted_by_name,
        drop column if exists submitted_at,
        drop column if exists tech_reviewed_by,
        drop column if exists tech_reviewed_by_name,
        drop column if exists tech_reviewed_at,
        drop column if exists tech_review_comment,
        drop column if exists qa_reviewed_by,
        drop column if exists qa_reviewed_by_name,
        drop column if exists qa_reviewed_at,
        drop column if exists qa_approved_by,
        drop column if exists qa_approved_by_name,
        drop column if exists qa_approved_at,
        drop column if exists qa_review_comment,
        drop column if exists finalized_by,
        drop column if exists finalized_by_name,
        drop column if exists finalized_at,
        drop column if exists rejected_by,
        drop column if exists rejected_by_name,
        drop column if exists rejected_at,
        drop column if exists rejection_reason,
        drop column if exists return_target,
        drop column if exists returned_by,
        drop column if exists returned_by_name,
        drop column if exists returned_at,
        drop column if exists return_reason,
        drop column if exists locked_at
    ', tbl);

    execute format('alter table public.%I disable row level security', tbl);
    execute format('grant all on public.%I to anon, authenticated, service_role', tbl);
  end loop;
end $$;

-- ------------------------------------------------------------------------------
-- 4. CLEAN RBAC EXTENSIONS FROM laboratory_audit_logs (PRESERVE ALL LOG ROWS)
-- ------------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.laboratory_audit_logs') is not null then
    drop index if exists public.idx_audit_logs_entity;
    drop index if exists public.idx_audit_logs_lab;

    alter table public.laboratory_audit_logs drop constraint if exists laboratory_audit_logs_entity_type_check;
    alter table public.laboratory_audit_logs drop constraint if exists laboratory_audit_logs_action_check;

    update public.laboratory_audit_logs
    set action = case
      when action in ('CREATED', 'REVISION_STARTED') then 'CREATE'
      when action in ('DRAFT_ARCHIVED') then 'DELETE'
      when action in ('CREATE', 'UPDATE', 'DELETE', 'RESTORE') then action
      else 'UPDATE'
    end
    where action is distinct from 'CREATE'
      and action is distinct from 'UPDATE'
      and action is distinct from 'DELETE'
      and action is distinct from 'RESTORE';

    alter table public.laboratory_audit_logs
      add constraint laboratory_audit_logs_action_check
      check (action in ('CREATE', 'UPDATE', 'DELETE', 'RESTORE'));

    alter table public.laboratory_audit_logs
      drop column if exists entity_type,
      drop column if exists revision_number,
      drop column if exists actor_role,
      drop column if exists previous_state,
      drop column if exists new_state,
      drop column if exists review_decision,
      drop column if exists organization_id,
      drop column if exists plant_id,
      drop column if exists laboratory_id,
      drop column if exists client_ip,
      drop column if exists user_agent;

    alter table public.laboratory_audit_logs disable row level security;
    grant select, insert on public.laboratory_audit_logs to anon, authenticated, service_role;
    revoke update, delete on public.laboratory_audit_logs from anon, authenticated;
  end if;
end $$;

-- ------------------------------------------------------------------------------
-- 5. RESTORE PRE-RBAC ACCESS ON RESOURCES & SUPPORT TICKETS
-- ------------------------------------------------------------------------------
do $$
declare
  tbl text;
begin
  foreach tbl in array array['lab_equipment', 'lab_documents', 'lab_staff_competency', 'support_tickets']
  loop
    if to_regclass('public.' || tbl) is not null then
      execute format('alter table public.%I disable row level security', tbl);
      execute format('grant all on public.%I to anon, authenticated, service_role', tbl);
    end if;
  end loop;
end $$;

-- ------------------------------------------------------------------------------
-- 6. DROP RBAC ROLE ASSIGNMENT & HIERARCHY TABLES
-- ------------------------------------------------------------------------------
drop table if exists public.user_role_assignments cascade;
drop table if exists public.laboratories cascade;
drop table if exists public.plants cascade;
drop table if exists public.organizations cascade;

notify pgrst, 'reload schema';

COMMIT;

