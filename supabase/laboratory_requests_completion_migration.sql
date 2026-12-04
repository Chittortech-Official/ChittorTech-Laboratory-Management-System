-- ============================================================================
-- ChittorTech QA LIMS — Laboratory Service Request Completion Migration
-- + Targeted Data Correction for Sample SC-20261203-43QI0-01
--
-- 1. Precisely identifies & replaces ONLY the single-column CHECK constraint
--    on public.laboratory_service_requests(status) via pg_attribute.
-- 2. Creates concurrency-safe, idempotent ct_try_complete_service_request()
--    enforcing:
--    - Zero-required-category guard (requires >= 1 valid requested category).
--    - Safe handling of null / empty / non-array chemical_tests & mechanical_tests.
--    - Explicit chemical_tester_id / mechanical_tester_id (no legacy fallback).
--    - Exact match on request_id, request_sample_id, bench_form_type, user_id,
--      workflow_status = 'finalized', is_locked = true, and
--      qa_approved_revision = revision_number.
--    - Linked mechanical_test_records finalized & locked check for mechanical.
-- 3. Safely corrects SC-20261203-43QI0-01 testing statuses from 'not_required'
--    to 'pending' without changing Tester assignments or lab readings.
-- ============================================================================

BEGIN;

-- 1. Precisely replace ONLY the CHECK constraint bound to laboratory_service_requests.status
DO $$
DECLARE
  v_conname text;
BEGIN
  FOR v_conname IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = ANY(c.conkey)
    WHERE n.nspname = 'public'
      AND t.relname = 'laboratory_service_requests'
      AND c.contype = 'c'
      AND a.attname = 'status'
      AND array_length(c.conkey, 1) = 1
  LOOP
    EXECUTE format('ALTER TABLE public.laboratory_service_requests DROP CONSTRAINT IF EXISTS %I', v_conname);
  END LOOP;
END $$;

ALTER TABLE public.laboratory_service_requests
  ADD CONSTRAINT chk_service_request_status
  CHECK (status IN ('pending_review', 'clarification_required', 'rejected', 'approved', 'assigned', 'completed'));

-- 2. Concurrency-safe, idempotent atomic parent request completion RPC
CREATE OR REPLACE FUNCTION public.ct_try_complete_service_request(p_request_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_req public.laboratory_service_requests%ROWTYPE;
  v_sample RECORD;
  v_sample_count integer := 0;
  v_required_category_count integer := 0;
  v_needs_chem boolean;
  v_needs_mech boolean;
  v_chem_count integer;
  v_chem_unfinalized boolean;
  v_mech_count integer;
  v_mech_unfinalized boolean;
BEGIN
  -- Lock parent request row to serialize concurrent final QA approvals
  SELECT * INTO v_req
  FROM public.laboratory_service_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'completed', false);
  END IF;

  IF v_req.status = 'completed' THEN
    RETURN jsonb_build_object('ok', true, 'completed', true, 'status', 'completed');
  END IF;

  IF v_req.status <> 'assigned' THEN
    RETURN jsonb_build_object('ok', true, 'completed', false, 'status', v_req.status);
  END IF;

  FOR v_sample IN
    SELECT *
    FROM public.laboratory_request_samples
    WHERE request_id = p_request_id
  LOOP
    v_sample_count := v_sample_count + 1;

    -- Explicit validation against malformed non-array requested-test values
    IF (v_sample.chemical_tests IS NOT NULL AND jsonb_typeof(v_sample.chemical_tests) <> 'array')
       OR (v_sample.mechanical_tests IS NOT NULL AND jsonb_typeof(v_sample.mechanical_tests) <> 'array') THEN
      RETURN jsonb_build_object('ok', true, 'completed', false, 'reason', 'MALFORMED_TEST_ARRAY');
    END IF;

    v_needs_chem :=
      v_sample.chemical_tests IS NOT NULL
      AND jsonb_array_length(v_sample.chemical_tests) > 0;

    v_needs_mech :=
      v_sample.mechanical_tests IS NOT NULL
      AND jsonb_array_length(v_sample.mechanical_tests) > 0;

    IF v_needs_chem THEN
      v_required_category_count := v_required_category_count + 1;

      -- Require explicit chemical_tester_id (no legacy assigned_tester_id fallback)
      IF v_sample.chemical_tester_id IS NULL
         OR v_sample.chemical_testing_status IS DISTINCT FROM 'completed' THEN
        RETURN jsonb_build_object('ok', true, 'completed', false, 'reason', 'CHEMICAL_INCOMPLETE');
      END IF;

      SELECT EXISTS (
        SELECT 1
        FROM public.laboratory_records lr
        WHERE lr.request_sample_id = v_sample.id
          AND lr.bench_form_type IN ('chemical_opc', 'chemical_ppc')
          AND lr.is_deleted = false
          AND (lr.workflow_status IS DISTINCT FROM 'finalized' OR lr.is_locked IS DISTINCT FROM true)
      ) INTO v_chem_unfinalized;

      IF v_chem_unfinalized THEN
        RETURN jsonb_build_object('ok', true, 'completed', false, 'reason', 'CHEMICAL_UNFINALIZED_EXISTS');
      END IF;

      SELECT COUNT(*) INTO v_chem_count
      FROM public.laboratory_records lr
      WHERE lr.request_id = p_request_id
        AND lr.request_sample_id = v_sample.id
        AND lr.bench_form_type IN ('chemical_opc', 'chemical_ppc')
        AND lr.user_id = v_sample.chemical_tester_id
        AND lr.is_deleted = false
        AND lr.workflow_status = 'finalized'
        AND lr.is_locked = true
        AND lr.qa_approved_revision = lr.revision_number;

      IF v_chem_count <> 1 THEN
        RETURN jsonb_build_object('ok', true, 'completed', false, 'reason', 'CHEMICAL_NOT_FINALIZED_LOCKED');
      END IF;
    END IF;

    IF v_needs_mech THEN
      v_required_category_count := v_required_category_count + 1;

      -- Require explicit mechanical_tester_id (no legacy assigned_tester_id fallback)
      IF v_sample.mechanical_tester_id IS NULL
         OR v_sample.mechanical_testing_status IS DISTINCT FROM 'completed' THEN
        RETURN jsonb_build_object('ok', true, 'completed', false, 'reason', 'MECHANICAL_INCOMPLETE');
      END IF;

      SELECT EXISTS (
        SELECT 1
        FROM public.laboratory_records lr
        WHERE lr.request_sample_id = v_sample.id
          AND lr.bench_form_type = 'mechanical'
          AND lr.is_deleted = false
          AND (lr.workflow_status IS DISTINCT FROM 'finalized' OR lr.is_locked IS DISTINCT FROM true)
      ) INTO v_mech_unfinalized;

      IF v_mech_unfinalized THEN
        RETURN jsonb_build_object('ok', true, 'completed', false, 'reason', 'MECHANICAL_UNFINALIZED_EXISTS');
      END IF;

      SELECT COUNT(*) INTO v_mech_count
      FROM public.laboratory_records lr
      JOIN public.mechanical_test_records mr
        ON mr.linked_record_id = lr.id
       AND mr.request_sample_id = v_sample.id
       AND mr.request_id = p_request_id
       AND mr.is_deleted = false
       AND mr.workflow_status = 'finalized'
       AND mr.is_locked = true
       AND mr.revision_number = lr.revision_number
      WHERE lr.request_id = p_request_id
        AND lr.request_sample_id = v_sample.id
        AND lr.bench_form_type = 'mechanical'
        AND lr.user_id = v_sample.mechanical_tester_id
        AND lr.is_deleted = false
        AND lr.workflow_status = 'finalized'
        AND lr.is_locked = true
        AND lr.qa_approved_revision = lr.revision_number;

      IF v_mech_count <> 1 THEN
        RETURN jsonb_build_object('ok', true, 'completed', false, 'reason', 'MECHANICAL_NOT_FINALIZED_LOCKED');
      END IF;
    END IF;
  END LOOP;

  IF v_sample_count = 0 OR v_required_category_count = 0 THEN
    RETURN jsonb_build_object('ok', true, 'completed', false, 'reason', 'NO_REQUIRED_TESTING');
  END IF;

  UPDATE public.laboratory_service_requests
  SET status = 'completed',
      updated_at = now()
  WHERE id = p_request_id;

  RETURN jsonb_build_object('ok', true, 'completed', true, 'status', 'completed');
END;
$$;

REVOKE ALL ON FUNCTION public.ct_try_complete_service_request(uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ct_try_complete_service_request(uuid) TO service_role;

-- 3. Targeted data correction for SC-20261203-43QI0-01 (REQ-20261203-43QI0)
UPDATE public.laboratory_request_samples s
SET
  chemical_testing_status = 'pending',
  mechanical_testing_status = 'pending',
  updated_at = now()
WHERE s.id = '8244071a-f0bb-48f3-8f60-83b412069f72'
  AND s.sample_code_no = 'SC-20261203-43QI0-01'
  AND s.chemical_testing_status = 'not_required'
  AND s.mechanical_testing_status = 'not_required'
  AND s.chemical_tester_id IS NOT NULL
  AND s.mechanical_tester_id IS NOT NULL
  AND jsonb_typeof(s.chemical_tests) = 'array'
  AND jsonb_array_length(s.chemical_tests) > 0
  AND jsonb_typeof(s.mechanical_tests) = 'array'
  AND jsonb_array_length(s.mechanical_tests) > 0
  AND NOT EXISTS (
    SELECT 1 FROM public.laboratory_records lr
    WHERE lr.request_sample_id = s.id AND lr.is_deleted = false
  )
  AND NOT EXISTS (
    SELECT 1 FROM public.mechanical_test_records mr
    WHERE mr.request_sample_id = s.id AND mr.is_deleted = false
  );

NOTIFY pgrst, 'reload schema';

COMMIT;
