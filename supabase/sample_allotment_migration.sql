-- ==============================================================================
-- CHITTORTECH QA LABORATORY MANAGEMENT SYSTEM — SAMPLE ALLOTMENT MIGRATION
-- Extends public.laboratory_request_samples with Sample Allotment fields:
--   Sample Code No., Description of Sample, Given By, Date of Receipt,
--   Chemical Testing Allocation, Mechanical Testing Allocation,
--   Future-stage tracking fields (Testing dates, Certificate, Disposal),
--   Allocation Remarks, and immutable Allocation History.
--
-- IMPORTANT:
-- - Additive, idempotent, transactional. Preserves 100% of existing requests/samples.
-- - Does NOT create unnecessary new tables.
-- - Execute manually in Supabase SQL Editor.
-- ==============================================================================

BEGIN;

alter table public.laboratory_request_samples
  add column if not exists sample_code_no text,
  add column if not exists sample_description text,
  add column if not exists given_by text,
  add column if not exists date_of_receipt date,
  add column if not exists chemical_tester_id text,
  add column if not exists chemical_tester_name text,
  add column if not exists mechanical_tester_id text,
  add column if not exists mechanical_tester_name text,
  add column if not exists allotted_by_id text,
  add column if not exists allotted_by_name text,
  add column if not exists allotted_at timestamp with time zone,
  add column if not exists allotment_remarks text,
  add column if not exists allocation_history jsonb not null default '[]'::jsonb,
  -- Future-stage columns (optional / recorded at later laboratory stages)
  add column if not exists date_of_testing date,
  add column if not exists date_of_testing_complete date,
  add column if not exists test_certificate_no text,
  add column if not exists test_certificate_date date,
  add column if not exists date_of_sample_disposal date;

create index if not exists idx_lab_request_samples_chem_tester
  on public.laboratory_request_samples (chemical_tester_id);
create index if not exists idx_lab_request_samples_mech_tester
  on public.laboratory_request_samples (mechanical_tester_id);
create index if not exists idx_lab_request_samples_code_no
  on public.laboratory_request_samples (sample_code_no);

notify pgrst, 'reload schema';

COMMIT;

