-- ============================================================================
-- ChittorTech QA LIMS — Laboratory Test Result Entry (Bench Data) Migration
-- Additive columns & indexes connecting laboratory_request_samples to
-- laboratory_records and mechanical_test_records without breaking standalone
-- daily testing records or existing approval workflows.
-- ============================================================================

BEGIN;

-- 1. Extend laboratory_records with request/sample linkage and structured bench data
ALTER TABLE public.laboratory_records
  ADD COLUMN IF NOT EXISTS request_sample_id uuid REFERENCES public.laboratory_request_samples(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS request_id uuid REFERENCES public.laboratory_service_requests(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS bench_form_type text,
  ADD COLUMN IF NOT EXISTS bench_observations jsonb,
  ADD COLUMN IF NOT EXISTS testing_start_date date,
  ADD COLUMN IF NOT EXISTS testing_completed_date date;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_lab_records_bench_form_type'
  ) THEN
    ALTER TABLE public.laboratory_records
      ADD CONSTRAINT chk_lab_records_bench_form_type
      CHECK (bench_form_type IS NULL OR bench_form_type IN ('chemical_opc', 'chemical_ppc', 'mechanical'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_lab_records_request_sample
  ON public.laboratory_records (request_sample_id)
  WHERE request_sample_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_lab_records_sample_form_unique
  ON public.laboratory_records (request_sample_id, bench_form_type)
  WHERE request_sample_id IS NOT NULL AND is_deleted = false;

-- 2. Extend mechanical_test_records with request/sample linkage and structured bench data
ALTER TABLE public.mechanical_test_records
  ADD COLUMN IF NOT EXISTS request_sample_id uuid REFERENCES public.laboratory_request_samples(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS request_id uuid REFERENCES public.laboratory_service_requests(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS bench_observations jsonb;

CREATE UNIQUE INDEX IF NOT EXISTS idx_mech_records_sample_unique
  ON public.mechanical_test_records (request_sample_id)
  WHERE request_sample_id IS NOT NULL AND is_deleted = false;

-- 3. Extend laboratory_request_samples with independent category-level progress & dates
ALTER TABLE public.laboratory_request_samples
  ADD COLUMN IF NOT EXISTS chemical_testing_status text NOT NULL DEFAULT 'not_required',
  ADD COLUMN IF NOT EXISTS mechanical_testing_status text NOT NULL DEFAULT 'not_required',
  ADD COLUMN IF NOT EXISTS chemical_date_of_testing date,
  ADD COLUMN IF NOT EXISTS chemical_date_of_testing_complete date,
  ADD COLUMN IF NOT EXISTS mechanical_date_of_testing date,
  ADD COLUMN IF NOT EXISTS mechanical_date_of_testing_complete date;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_sample_chem_testing_status'
  ) THEN
    ALTER TABLE public.laboratory_request_samples
      ADD CONSTRAINT chk_sample_chem_testing_status
      CHECK (chemical_testing_status IN (
        'not_required', 'pending', 'draft', 'in_progress', 'submitted', 'tech_approved', 'returned', 'completed'
      ));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_sample_mech_testing_status'
  ) THEN
    ALTER TABLE public.laboratory_request_samples
      ADD CONSTRAINT chk_sample_mech_testing_status
      CHECK (mechanical_testing_status IN (
        'not_required', 'pending', 'draft', 'in_progress', 'submitted', 'tech_approved', 'returned', 'completed'
      ));
  END IF;
END $$;

-- Backfill existing allocated samples so requested categories start in 'pending'
UPDATE public.laboratory_request_samples
SET
  chemical_testing_status = CASE
    WHEN jsonb_typeof(chemical_tests) = 'array' AND jsonb_array_length(chemical_tests) > 0 AND chemical_testing_status = 'not_required'
      THEN 'pending'
    ELSE chemical_testing_status
  END,
  mechanical_testing_status = CASE
    WHEN jsonb_typeof(mechanical_tests) = 'array' AND jsonb_array_length(mechanical_tests) > 0 AND mechanical_testing_status = 'not_required'
      THEN 'pending'
    ELSE mechanical_testing_status
  END;

NOTIFY pgrst, 'reload schema';

COMMIT;

