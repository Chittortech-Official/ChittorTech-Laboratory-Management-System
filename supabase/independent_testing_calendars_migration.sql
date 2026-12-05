-- ==============================================================================
-- CHITTORTECH QA LABORATORY MANAGEMENT SYSTEM
-- INDEPENDENT CHEMICAL & MECHANICAL TESTING CALENDARS MIGRATION
--
-- Additive, idempotent, backward-compatible migration.
-- Adds separate planned Start Date & Expected Completion Date columns for
-- Chemical Testing and Mechanical Testing on public.laboratory_request_samples.
--
-- Preserves:
-- - Existing public.laboratory_request_samples.expected_completion_date (legacy)
-- - All historical requests, Tester assignments, and lab readings (left NULL)
-- ==============================================================================

BEGIN;

ALTER TABLE public.laboratory_request_samples
  ADD COLUMN IF NOT EXISTS chemical_start_date date,
  ADD COLUMN IF NOT EXISTS chemical_expected_completion_date date,
  ADD COLUMN IF NOT EXISTS mechanical_start_date date,
  ADD COLUMN IF NOT EXISTS mechanical_expected_completion_date date;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_chem_schedule_range'
      AND conrelid = 'public.laboratory_request_samples'::regclass
  ) THEN
    ALTER TABLE public.laboratory_request_samples
      ADD CONSTRAINT chk_chem_schedule_range
      CHECK (
        chemical_start_date IS NULL
        OR chemical_expected_completion_date IS NULL
        OR chemical_expected_completion_date >= chemical_start_date
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_mech_schedule_range'
      AND conrelid = 'public.laboratory_request_samples'::regclass
  ) THEN
    ALTER TABLE public.laboratory_request_samples
      ADD CONSTRAINT chk_mech_schedule_range
      CHECK (
        mechanical_start_date IS NULL
        OR mechanical_expected_completion_date IS NULL
        OR mechanical_expected_completion_date >= mechanical_start_date
      );
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';

COMMIT;

