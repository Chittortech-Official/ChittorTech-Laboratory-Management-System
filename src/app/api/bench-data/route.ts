import { createClient } from '@supabase/supabase-js';
import { requireActiveUserSession } from '@/lib/auth/session';
import { noStoreJson } from '@/lib/auth/adminGuard';
import {
  calculateChemicalBenchResults,
  calculateMechanicalBenchResults,
  getApplicableBenchForms,
  validateBenchSubmission,
} from '@/lib/laboratory/benchDataEngine';
import { generateApplicationRef } from '@/lib/laboratory/approvalWorkflow';
import type { ApprovalAction, BenchFormType, CategoryTestingStatus } from '@/types';

export const dynamic = 'force-dynamic';

function getSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
  if (!url || !key) throw new Error('Supabase environment variables missing');
  return createClient(url, key, { auth: { persistSession: false } });
}

function getSampleCategoryField(formType: BenchFormType): 'chemical' | 'mechanical' {
  return formType === 'mechanical' ? 'mechanical' : 'chemical';
}

function safeDbPercent(val: number | null, maxAbs = 999.99): number | null {
  if (val === null || !Number.isFinite(val)) return null;
  if (Math.abs(val) > maxAbs) return null;
  return val;
}

function deriveOverallSampleAllocationStatus(sample: {
  chemical_tests?: string[];
  mechanical_tests?: string[];
  chemical_testing_status?: string;
  mechanical_testing_status?: string;
}): 'assigned' | 'in_progress' | 'completed' {
  const needsChem = (sample.chemical_tests?.length || 0) > 0;
  const needsMech = (sample.mechanical_tests?.length || 0) > 0;
  const chemDone = !needsChem || sample.chemical_testing_status === 'completed';
  const mechDone = !needsMech || sample.mechanical_testing_status === 'completed';
  if (chemDone && mechDone && (needsChem || needsMech)) {
    return 'completed';
  }
  const chemStarted = needsChem && sample.chemical_testing_status && sample.chemical_testing_status !== 'pending';
  const mechStarted = needsMech && sample.mechanical_testing_status && sample.mechanical_testing_status !== 'pending';
  return chemStarted || mechStarted ? 'in_progress' : 'assigned';
}

// GET /api/bench-data?sampleId=... - Load assigned sample, applicable bench forms, and saved draft/submitted records
export async function GET(request: Request) {
  try {
    const auth = await requireActiveUserSession(request, ['tester', 'technical_manager', 'qa_manager']);
    if (!auth.ok) return auth.response;

    const { searchParams } = new URL(request.url);
    const sampleId = String(searchParams.get('sampleId') || '').trim();
    if (!sampleId) {
      return noStoreJson({ success: false, error: 'sampleId is required.' }, { status: 400 });
    }

    const supabase = getSupabase();
    const { data: sample, error: sErr } = await supabase
      .from('laboratory_request_samples')
      .select('*')
      .eq('id', sampleId)
      .maybeSingle();

    if (sErr || !sample) {
      return noStoreJson({ success: false, error: 'Assigned sample not found.' }, { status: 404 });
    }

    const { data: reqRow, error: rErr } = await supabase
      .from('laboratory_service_requests')
      .select('*')
      .eq('id', sample.request_id)
      .maybeSingle();

    if (rErr || !reqRow) {
      return noStoreJson({ success: false, error: 'Parent laboratory request not found.' }, { status: 404 });
    }

    const isManager = auth.role === 'technical_manager' || auth.role === 'qa_manager';
    const applicableForms: BenchFormType[] = isManager
      ? [
          ...((sample.chemical_tests?.length || 0) > 0
            ? ([sample.product_type === 'PPC' || sample.product_type === 'PPC perf. +' ? 'chemical_ppc' : 'chemical_opc'] as BenchFormType[])
            : []),
          ...((sample.mechanical_tests?.length || 0) > 0 ? (['mechanical'] as BenchFormType[]) : []),
        ]
      : getApplicableBenchForms(sample, auth.session.sub);

    if (!isManager && applicableForms.length === 0) {
      return noStoreJson(
        { success: false, error: 'You are not assigned to any testing category on this sample.' },
        { status: 403 }
      );
    }

    const { data: existingRecords } = await supabase
      .from('laboratory_records')
      .select('*')
      .eq('request_sample_id', sampleId)
      .eq('is_deleted', false);

    const recordsByForm: Record<string, any> = {};
    for (const rec of existingRecords || []) {
      if (rec.bench_form_type && applicableForms.includes(rec.bench_form_type)) {
        if (isManager && rec.workflow_status === 'draft') continue;
        recordsByForm[rec.bench_form_type] = rec;
      }
    }

    return noStoreJson({
      success: true,
      request: reqRow,
      sample,
      applicableForms,
      recordsByForm,
    });
  } catch (err: any) {
    console.error('GET /api/bench-data error:', err);
    return noStoreJson({ success: false, error: err?.message || 'Internal server error' }, { status: 500 });
  }
}

// POST /api/bench-data - Save draft or submit validated bench observations into the approval workflow
export async function POST(request: Request) {
  try {
    const auth = await requireActiveUserSession(request, ['tester']);
    if (!auth.ok) return auth.response;

    const body = await request.json().catch(() => ({}));
    const sampleId = String(body?.sampleId || '').trim();
    const formType = body?.formType as BenchFormType;
    const actionMode = body?.action === 'submit' ? 'submit' : 'save_draft';
    const expectedUpdatedAt = typeof body?.expectedUpdatedAt === 'string' ? body.expectedUpdatedAt : null;
    const observations = (body?.observations || {}) as Record<string, any>;

    if (!sampleId || !['chemical_opc', 'chemical_ppc', 'mechanical'].includes(formType)) {
      return noStoreJson({ success: false, error: 'Valid sampleId and formType are required.' }, { status: 400 });
    }

    const supabase = getSupabase();

    // 1. Verify sample & tester assignment on backend
    const { data: sample, error: sErr } = await supabase
      .from('laboratory_request_samples')
      .select('*')
      .eq('id', sampleId)
      .maybeSingle();

    if (sErr || !sample) {
      return noStoreJson({ success: false, error: 'Assigned sample not found.' }, { status: 404 });
    }

    const allowedForms = getApplicableBenchForms(sample, auth.session.sub);
    if (!allowedForms.includes(formType)) {
      return noStoreJson(
        { success: false, error: `You are not authorized to enter ${formType} results for this sample.` },
        { status: 403 }
      );
    }

    // 2. Check existing record for this sample + formType
    const { data: existingRec } = await supabase
      .from('laboratory_records')
      .select('*')
      .eq('request_sample_id', sampleId)
      .eq('bench_form_type', formType)
      .eq('is_deleted', false)
      .maybeSingle();

    if (existingRec) {
      if (existingRec.user_id !== auth.session.sub) {
        return noStoreJson({ success: false, error: 'You can only edit your own test result entry.' }, { status: 403 });
      }
      if (
        existingRec.is_locked ||
        existingRec.workflow_status === 'finalized' ||
        existingRec.workflow_status === 'pending_technical_review' ||
        existingRec.workflow_status === 'pending_qa_approval'
      ) {
        return noStoreJson(
          { success: false, error: `Cannot modify record while status is "${existingRec.workflow_status}".` },
          { status: 409 }
        );
      }
      if (
        expectedUpdatedAt &&
        existingRec.updated_at &&
        new Date(existingRec.updated_at).getTime() > new Date(expectedUpdatedAt).getTime()
      ) {
        return noStoreJson(
          {
            success: false,
            code: 'CONFLICT_NEWER_DRAFT',
            error: 'A newer draft exists in another session/tab. Refresh before saving to avoid overwriting newer observations.',
          },
          { status: 409 }
        );
      }
    }

    // 3. Recalculate server-side (never trust client-computed values)
    const categoryKey = getSampleCategoryField(formType);
    const requestedTests: string[] =
      categoryKey === 'mechanical' ? sample.mechanical_tests || [] : sample.chemical_tests || [];

    if (actionMode === 'submit') {
      const validation = validateBenchSubmission({
        formType,
        productType: sample.product_type,
        requestedTests,
        observations,
      });
      if (!validation.valid) {
        return noStoreJson(
          { success: false, error: validation.errors[0], errors: validation.errors },
          { status: 400 }
        );
      }
    }

    const testingStartDate = String(observations.testing_start_date || '').trim() || null;
    const testingCompletedDate = String(observations.testing_completed_date || '').trim() || null;
    const sampleCode = sample.sample_code_no || sample.sample_lab_id || sample.id.slice(0, 8).toUpperCase();
    const testDate = testingCompletedDate || testingStartDate || new Date().toISOString().slice(0, 10);

    let labRecordPayload: Record<string, any>;
    let calculatedSummary: Record<string, any>;

    if (formType === 'chemical_opc' || formType === 'chemical_ppc') {
      const calc = calculateChemicalBenchResults(formType, observations);
      calculatedSummary = calc;
      const benchPayload = {
        formType,
        productType: sample.product_type,
        requestedTests,
        raw: observations,
        calculated: calc,
        analystName: auth.session.fullName || 'Tester',
        sampleCode,
      };
      labRecordPayload = {
        user_id: auth.session.sub,
        test_date: testDate,
        category: `${sample.product_type} (${formType === 'chemical_ppc' ? 'Chemical PPC' : 'Chemical OPC'})`,
        sample_id: sampleCode,
        shift: 'General',
        loi: safeDbPercent(calc.loi),
        ir: safeDbPercent(calc.ir),
        so3: safeDbPercent(calc.so3),
        chloride: safeDbPercent(calc.chloride, 99.9999),
        silica: formType === 'chemical_opc' ? safeDbPercent(calc.sio2) : null,
        iron: formType === 'chemical_opc' ? safeDbPercent(calc.fe2o3) : null,
        alumina: formType === 'chemical_opc' ? safeDbPercent(calc.al2o3) : null,
        lime: formType === 'chemical_opc' ? safeDbPercent(calc.cao) : null,
        magnesia: safeDbPercent(calc.mgo),
        request_sample_id: sample.id,
        request_id: sample.request_id,
        bench_form_type: formType,
        bench_observations: benchPayload,
        testing_start_date: testingStartDate,
        testing_completed_date: testingCompletedDate,
        notes: `Service Request Sample ${sampleCode} — ${formType.toUpperCase()}`,
      };
    } else {
      const calc = calculateMechanicalBenchResults(observations);
      calculatedSummary = calc;
      const benchPayload = {
        formType: 'mechanical',
        productType: sample.product_type,
        requestedTests,
        raw: observations,
        calculated: calc,
        analystName: auth.session.fullName || 'Tester',
        sampleCode,
      };
      labRecordPayload = {
        user_id: auth.session.sub,
        test_date: testDate,
        category: `${sample.product_type} (Mechanical Testing)`,
        sample_id: sampleCode,
        shift: 'General',
        request_sample_id: sample.id,
        request_id: sample.request_id,
        bench_form_type: 'mechanical',
        bench_observations: benchPayload,
        testing_start_date: testingStartDate,
        testing_completed_date: testingCompletedDate,
        notes: `Service Request Sample ${sampleCode} — MECHANICAL`,
      };
    }

    // 4. Insert or Update laboratory_records
    let savedRecord: any;
    const isNewRecord = !existingRec;

    if (isNewRecord) {
      const { data: inserted, error: insErr } = await supabase
        .from('laboratory_records')
        .insert({
          ...labRecordPayload,
          workflow_status: 'draft',
          revision_number: 1,
        })
        .select('*')
        .single();

      if (insErr || !inserted) {
        return noStoreJson({ success: false, error: insErr?.message || 'Failed to save bench record.' }, { status: 500 });
      }
      const appRef = generateApplicationRef(inserted.id);
      const { data: withRef } = await supabase
        .from('laboratory_records')
        .update({ application_ref: appRef })
        .eq('id', inserted.id)
        .select('*')
        .single();
      savedRecord = withRef || inserted;

      await supabase.from('laboratory_approval_events').insert({
        record_id: savedRecord.id,
        application_ref: savedRecord.application_ref,
        sample_id: savedRecord.sample_id,
        revision_number: 1,
        event_type: 'DRAFT_CREATED',
        actor_id: auth.session.sub,
        actor_name: auth.session.fullName || 'Tester',
        actor_role: 'tester',
        previous_status: null,
        new_status: 'draft',
        remarks: `Created ${formType} bench draft`,
        snapshot: { bench_observations: savedRecord.bench_observations },
      });
    } else {
      const { data: updated, error: updErr } = await supabase
        .from('laboratory_records')
        .update(labRecordPayload)
        .eq('id', existingRec.id)
        .select('*')
        .single();

      if (updErr || !updated) {
        return noStoreJson({ success: false, error: updErr?.message || 'Failed to update bench record.' }, { status: 500 });
      }
      savedRecord = updated;
    }

    // 5. If mechanical, upsert mechanical_test_records linked to laboratory_records.id
    if (formType === 'mechanical') {
      const calc = calculatedSummary;
      const mechPayload = {
        user_id: auth.session.sub,
        test_date: testDate,
        category: sample.product_type,
        shift: 'General',
        nc_pct: calc.consistency_avg_pct,
        blaine_m2_kg: calc.fineness_avg_m2_kg,
        ist_min: calc.initial_setting_avg_min,
        fst_min: calc.final_setting_avg_min,
        soundness_le_chat: calc.le_chatelier_avg_mm,
        soundness_autoclv: calc.autoclave_avg_pct,
        cs_3d: calc.cs_3d_avg_mpa,
        cs_7d: calc.cs_7d_avg_mpa,
        cs_28d: calc.cs_28d_avg_mpa,
        linked_record_id: savedRecord.id,
        request_sample_id: sample.id,
        request_id: sample.request_id,
        bench_observations: savedRecord.bench_observations,
        workflow_status: savedRecord.workflow_status,
        revision_number: savedRecord.revision_number || 1,
      };

      const { data: existingMech } = await supabase
        .from('mechanical_test_records')
        .select('id')
        .eq('request_sample_id', sample.id)
        .eq('is_deleted', false)
        .maybeSingle();

      if (existingMech?.id) {
        await supabase.from('mechanical_test_records').update(mechPayload).eq('id', existingMech.id);
      } else {
        await supabase.from('mechanical_test_records').insert(mechPayload);
      }
    }

    // 6. If action === 'submit', transition atomically through existing approval RPC
    let finalRecord = savedRecord;
    let nextCategoryStatus: CategoryTestingStatus =
      savedRecord.workflow_status === 'returned_for_correction' ? 'returned' : 'draft';

    if (actionMode === 'submit') {
      const currentStatus = savedRecord.workflow_status || 'draft';
      const transitionAction: ApprovalAction =
        currentStatus === 'returned_for_correction' ? 'resubmit' : 'submit';

      const { data: rpcRes, error: rpcErr } = await supabase.rpc('ct_transition_lab_record_workflow', {
        p_record_id: savedRecord.id,
        p_action: transitionAction,
        p_actor_id: auth.session.sub,
        p_actor_name: auth.session.fullName || 'Tester',
        p_actor_role: 'tester',
        p_expected_status: currentStatus,
        p_expected_revision: Number(savedRecord.revision_number ?? 1),
        p_remarks: `Submitted ${formType} bench results for Technical Review`,
        p_actor_email: auth.session.email || null,
      });

      if (rpcErr || !rpcRes?.ok) {
        return noStoreJson(
          {
            success: false,
            error: rpcRes?.error || rpcErr?.message || 'Failed to submit results into approval workflow.',
          },
          { status: 400 }
        );
      }

      const { data: refreshed } = await supabase
        .from('laboratory_records')
        .select('*')
        .eq('id', savedRecord.id)
        .single();
      if (refreshed) finalRecord = refreshed;
      nextCategoryStatus = 'submitted';
    }

    // 7. Update category-level progress & testing dates on laboratory_request_samples
    const samplePatch: Record<string, any> = {};
    if (categoryKey === 'chemical') {
      samplePatch.chemical_testing_status = nextCategoryStatus;
      if (testingStartDate) samplePatch.chemical_date_of_testing = testingStartDate;
      if (actionMode === 'submit' && testingCompletedDate) {
        samplePatch.chemical_date_of_testing_complete = testingCompletedDate;
      }
    } else {
      samplePatch.mechanical_testing_status = nextCategoryStatus;
      if (testingStartDate) samplePatch.mechanical_date_of_testing = testingStartDate;
      if (actionMode === 'submit' && testingCompletedDate) {
        samplePatch.mechanical_date_of_testing_complete = testingCompletedDate;
      }
    }

    const startDates = [
      categoryKey === 'chemical' ? testingStartDate : sample.chemical_date_of_testing,
      categoryKey === 'mechanical' ? testingStartDate : sample.mechanical_date_of_testing,
      sample.date_of_testing,
    ].filter(Boolean) as string[];
    if (startDates.length > 0) {
      samplePatch.date_of_testing = startDates.sort()[0];
    }

    const updatedSampleState = { ...sample, ...samplePatch };
    samplePatch.allocation_status = deriveOverallSampleAllocationStatus(updatedSampleState);

    await supabase
      .from('laboratory_request_samples')
      .update(samplePatch)
      .eq('id', sample.id);

    return noStoreJson({
      success: true,
      action: actionMode,
      record: finalRecord,
      calculated: calculatedSummary,
    });
  } catch (err: any) {
    console.error('POST /api/bench-data error:', err);
    return noStoreJson({ success: false, error: err?.message || 'Internal server error' }, { status: 500 });
  }
}
