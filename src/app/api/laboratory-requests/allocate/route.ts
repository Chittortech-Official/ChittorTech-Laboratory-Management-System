import { createClient } from '@supabase/supabase-js';
import { requireActiveUserSession } from '@/lib/auth/session';
import { noStoreJson } from '@/lib/auth/adminGuard';
import { insertAuditLog } from '@/lib/laboratory/auditHelper';
import { computeAllocationProgress, isValidCalendarIsoDate } from '@/lib/laboratory/serviceRequestConstants';

export const dynamic = 'force-dynamic';

function getSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
  if (!url || !key) throw new Error('Supabase environment variables missing');
  return createClient(url, key, { auth: { persistSession: false } });
}

// POST /api/laboratory-requests/allocate - Technical Manager Sample Allotment (Chemical & Mechanical)
export async function POST(request: Request) {
  try {
    const auth = await requireActiveUserSession(request, ['technical_manager']);
    if (!auth.ok) return auth.response;

    const body = await request.json().catch(() => ({}));
    const requestId = String(body?.request_id || '').trim();
    const allocations = Array.isArray(body?.allocations) ? body.allocations : [];

    if (!requestId || allocations.length === 0) {
      return noStoreJson(
        { success: false, error: 'Request ID and at least one sample allotment entry are required.' },
        { status: 400 }
      );
    }

    const supabase = getSupabase();

    // 1. Verify parent request exists & is feasibility-approved (or already assigned for sample-level updates)
    const { data: parentReq, error: reqErr } = await supabase
      .from('laboratory_service_requests')
      .select('*')
      .eq('id', requestId)
      .maybeSingle();

    if (reqErr || !parentReq) {
      return noStoreJson({ success: false, error: 'Laboratory service request not found.' }, { status: 404 });
    }

    if (parentReq.status !== 'approved' && parentReq.status !== 'assigned') {
      return noStoreJson(
        {
          success: false,
          error: 'Sample allotment is blocked until the Technical Manager completes and approves Feasibility Review.',
        },
        { status: 409 }
      );
    }

    // 2. Fetch existing samples for this request
    const { data: existingSamples, error: samplesErr } = await supabase
      .from('laboratory_request_samples')
      .select('*')
      .eq('request_id', requestId);

    if (samplesErr) {
      return noStoreJson({ success: false, error: samplesErr.message }, { status: 500 });
    }

    const sampleById = new Map<string, any>();
    for (const s of existingSamples || []) {
      sampleById.set(s.id, s);
    }

    // 3. Collect & verify all referenced Tester IDs are active Testers in user_role_assignments
    const testerIds = Array.from(
      new Set(
        allocations
          .flatMap((a: any) => [a?.chemical_tester_id, a?.mechanical_tester_id])
          .map((x: any) => String(x || '').trim())
          .filter(Boolean)
      )
    );

    if (testerIds.length === 0) {
      return noStoreJson(
        { success: false, error: 'Please allot at least one Chemical or Mechanical Tester.' },
        { status: 400 }
      );
    }

    const { data: validTesters, error: testerErr } = await supabase
      .from('user_role_assignments')
      .select('user_id, full_name, email, role, is_active')
      .in('user_id', testerIds)
      .eq('role', 'tester')
      .eq('is_active', true);

    if (testerErr) {
      return noStoreJson({ success: false, error: testerErr.message }, { status: 500 });
    }

    const testerMap = new Map<string, string>();
    for (const t of validTesters || []) {
      testerMap.set(t.user_id, t.full_name || t.email?.split('@')[0] || 'Tester');
    }

    // Check duplicate sample_code_no within submitted allocations
    const seenCodes = new Set<string>();
    for (const alloc of allocations) {
      const code = String(alloc?.sample_code_no || '').trim();
      if (!code) {
        return noStoreJson({ success: false, error: 'Sample Code No. is required for every allotted sample.' }, { status: 400 });
      }
      const norm = code.toLowerCase();
      if (seenCodes.has(norm)) {
        return noStoreJson(
          { success: false, error: `Duplicate Sample Code No. "${code}" within the same request.` },
          { status: 400 }
        );
      }
      seenCodes.add(norm);
    }

    const nowIso = new Date().toISOString();
    const todayIso = nowIso.split('T')[0];

    // 4. Validate and persist each sample allotment
    for (const alloc of allocations) {
      const sampleId = String(alloc?.sample_id || '').trim();
      const existingSample = sampleById.get(sampleId);
      if (!existingSample) {
        return noStoreJson({ success: false, error: 'Invalid sample ID for this request.' }, { status: 400 });
      }

      const sampleCodeNo = String(alloc?.sample_code_no || '').trim();
      const sampleDescription = String(alloc?.sample_description || '').trim();
      const givenBy = String(alloc?.given_by || '').trim();
      const dateOfReceipt = String(alloc?.date_of_receipt || '').trim();
      const chemTesterId = String(alloc?.chemical_tester_id || '').trim() || null;
      const mechTesterId = String(alloc?.mechanical_tester_id || '').trim() || null;
      const chemStartDate = String(alloc?.chemical_start_date || '').trim() || null;
      const chemExpectedDate = String(alloc?.chemical_expected_completion_date || '').trim() || null;
      const mechStartDate = String(alloc?.mechanical_start_date || '').trim() || null;
      const mechExpectedDate = String(alloc?.mechanical_expected_completion_date || '').trim() || null;
      const expectedDate =
        String(alloc?.expected_completion_date || '').trim() ||
        existingSample.expected_completion_date ||
        null;
      const remarks = typeof alloc?.allotment_remarks === 'string' ? alloc.allotment_remarks.trim() : null;

      if (!sampleDescription || !givenBy || !dateOfReceipt) {
        return noStoreJson(
          {
            success: false,
            error: `Sample "${sampleCodeNo}": Description of Sample, Given By, and Date of Receipt are mandatory.`,
          },
          { status: 400 }
        );
      }

      if (!isValidCalendarIsoDate(dateOfReceipt)) {
        return noStoreJson(
          {
            success: false,
            error: `Sample "${sampleCodeNo}": Date of Receipt must be a valid YYYY-MM-DD calendar date.`,
          },
          { status: 400 }
        );
      }

      if (
        (chemStartDate && !isValidCalendarIsoDate(chemStartDate)) ||
        (chemExpectedDate && !isValidCalendarIsoDate(chemExpectedDate)) ||
        (mechStartDate && !isValidCalendarIsoDate(mechStartDate)) ||
        (mechExpectedDate && !isValidCalendarIsoDate(mechExpectedDate))
      ) {
        return noStoreJson(
          { success: false, error: `Sample "${sampleCodeNo}": Schedule dates must be valid YYYY-MM-DD calendar dates.` },
          { status: 400 }
        );
      }

      const hasChem = Array.isArray(existingSample.chemical_tests) && existingSample.chemical_tests.length > 0;
      const hasMech = Array.isArray(existingSample.mechanical_tests) && existingSample.mechanical_tests.length > 0;

      if (chemTesterId && !hasChem) {
        return noStoreJson(
          { success: false, error: `Sample "${sampleCodeNo}" has no Chemical tests requested.` },
          { status: 400 }
        );
      }
      if (mechTesterId && !hasMech) {
        return noStoreJson(
          { success: false, error: `Sample "${sampleCodeNo}" has no Mechanical tests requested.` },
          { status: 400 }
        );
      }
      if (!hasChem && (chemStartDate || chemExpectedDate)) {
        return noStoreJson(
          { success: false, error: `Sample "${sampleCodeNo}" has no Chemical tests requested for Chemical scheduling.` },
          { status: 400 }
        );
      }
      if (!hasMech && (mechStartDate || mechExpectedDate)) {
        return noStoreJson(
          { success: false, error: `Sample "${sampleCodeNo}" has no Mechanical tests requested for Mechanical scheduling.` },
          { status: 400 }
        );
      }
      if (hasChem && (chemTesterId || chemStartDate || chemExpectedDate)) {
        if (!chemStartDate || !chemExpectedDate) {
          return noStoreJson(
            {
              success: false,
              error: `Sample "${sampleCodeNo}": Both Chemical Testing Start Date and Chemical Expected Completion Date are required.`,
            },
            { status: 400 }
          );
        }
      }
      if (hasMech && (mechTesterId || mechStartDate || mechExpectedDate)) {
        if (!mechStartDate || !mechExpectedDate) {
          return noStoreJson(
            {
              success: false,
              error: `Sample "${sampleCodeNo}": Both Mechanical Testing Start Date and Mechanical Expected Completion Date are required.`,
            },
            { status: 400 }
          );
        }
      }
      if (chemStartDate && chemExpectedDate && chemExpectedDate < chemStartDate) {
        return noStoreJson(
          {
            success: false,
            error: `Sample "${sampleCodeNo}": Chemical Expected Completion Date cannot precede Chemical Start Date.`,
          },
          { status: 400 }
        );
      }
      if (mechStartDate && mechExpectedDate && mechExpectedDate < mechStartDate) {
        return noStoreJson(
          {
            success: false,
            error: `Sample "${sampleCodeNo}": Mechanical Expected Completion Date cannot precede Mechanical Start Date.`,
          },
          { status: 400 }
        );
      }
      if (chemTesterId && !testerMap.has(chemTesterId)) {
        return noStoreJson(
          { success: false, error: 'Selected Chemical Tester must be an active Tester account.' },
          { status: 400 }
        );
      }
      if (mechTesterId && !testerMap.has(mechTesterId)) {
        return noStoreJson(
          { success: false, error: 'Selected Mechanical Tester must be an active Tester account.' },
          { status: 400 }
        );
      }

      const chemTesterName = chemTesterId ? testerMap.get(chemTesterId)! : null;
      const mechTesterName = mechTesterId ? testerMap.get(mechTesterId)! : null;

      // Preserve previous allocation history if already allotted
      const prevHistory = Array.isArray(existingSample.allocation_history) ? existingSample.allocation_history : [];
      const wasPreviouslyAllotted = Boolean(
        existingSample.chemical_tester_id || existingSample.mechanical_tester_id || existingSample.assigned_tester_id
      );
      const nextHistory = wasPreviouslyAllotted
        ? [
            ...prevHistory,
            {
              sample_code_no: existingSample.sample_code_no || existingSample.sample_lab_id || null,
              chemical_tester_id: existingSample.chemical_tester_id || null,
              chemical_tester_name: existingSample.chemical_tester_name || null,
              mechanical_tester_id: existingSample.mechanical_tester_id || null,
              mechanical_tester_name: existingSample.mechanical_tester_name || null,
              allotted_by_id: existingSample.allotted_by_id || existingSample.assigned_by_id || auth.session.sub,
              allotted_by_name: existingSample.allotted_by_name || existingSample.assigned_by_name || 'Technical Manager',
              allotted_at: existingSample.allotted_at || existingSample.assigned_at || nowIso,
              remarks: existingSample.allotment_remarks || existingSample.special_instructions || null,
            },
          ]
        : prevHistory;

      const sampleProgress = computeAllocationProgress([
        {
          chemical_tests: existingSample.chemical_tests,
          mechanical_tests: existingSample.mechanical_tests,
          chemical_tester_id: chemTesterId,
          mechanical_tester_id: mechTesterId,
        },
      ]);

      const primaryLegacyTesterId = chemTesterId || mechTesterId;
      const primaryLegacyTesterName = chemTesterName || mechTesterName;

      const resolveCategoryStatus = (hasTests: boolean, existingStatus?: string | null) => {
        if (!hasTests) return 'not_required';
        if (!existingStatus || existingStatus === 'not_required') return 'pending';
        return existingStatus;
      };
      const nextChemStatus = resolveCategoryStatus(hasChem, existingSample.chemical_testing_status);
      const nextMechStatus = resolveCategoryStatus(hasMech, existingSample.mechanical_testing_status);

      const { data: updatedSample, error: updSampleErr } = await supabase
        .from('laboratory_request_samples')
        .update({
          sample_code_no: sampleCodeNo,
          sample_description: sampleDescription,
          given_by: givenBy,
          date_of_receipt: dateOfReceipt,
          chemical_tester_id: chemTesterId,
          chemical_tester_name: chemTesterName,
          mechanical_tester_id: mechTesterId,
          mechanical_tester_name: mechTesterName,
          chemical_start_date: hasChem ? chemStartDate : null,
          chemical_expected_completion_date: hasChem ? chemExpectedDate : null,
          mechanical_start_date: hasMech ? mechStartDate : null,
          mechanical_expected_completion_date: hasMech ? mechExpectedDate : null,
          chemical_testing_status: nextChemStatus,
          mechanical_testing_status: nextMechStatus,
          allotted_by_id: auth.session.sub,
          allotted_by_name: auth.session.fullName || 'Technical Manager',
          allotted_at: nowIso,
          allotment_remarks: remarks || null,
          allocation_history: nextHistory,
          allocation_status: sampleProgress.isFullyAllocated ? 'assigned' : 'unassigned',
          assigned_tester_id: primaryLegacyTesterId,
          assigned_tester_name: primaryLegacyTesterName,
          assigned_by_id: auth.session.sub,
          assigned_by_name: auth.session.fullName || 'Technical Manager',
          assignment_date: todayIso,
          expected_completion_date: expectedDate,
          special_instructions: remarks || null,
          assigned_at: nowIso,
          updated_at: nowIso,
        })
        .eq('id', sampleId)
        .eq('request_id', requestId)
        .select()
        .single();

      if (updSampleErr) {
        if (updSampleErr.code === '42703') {
          return noStoreJson(
            {
              success: false,
              error: 'Sample Allotment migration required: please execute supabase/sample_allotment_migration.sql in Supabase SQL Editor.',
            },
            { status: 503 }
          );
        }
        return noStoreJson({ success: false, error: updSampleErr.message }, { status: 500 });
      }

      sampleById.set(sampleId, updatedSample);
    }

    // 5. Compute overall request allocation status (only mark 'assigned' if ALL required work is allotted)
    const overallProgress = computeAllocationProgress(Array.from(sampleById.values()));
    const nextRequestStatus = overallProgress.isFullyAllocated ? 'assigned' : 'approved';

    const { data: updatedReq, error: updReqErr } = await supabase
      .from('laboratory_service_requests')
      .update({ status: nextRequestStatus, updated_at: nowIso })
      .eq('id', requestId)
      .select()
      .single();

    if (updReqErr) {
      return noStoreJson({ success: false, error: updReqErr.message }, { status: 500 });
    }

    await insertAuditLog({
      supabase,
      recordId: requestId,
      sampleId: parentReq.request_number,
      action: 'UPDATE',
      actorRole: auth.role,
      changedById: auth.session.sub,
      changedByName: auth.session.fullName || 'Technical Manager',
      changedByEmail: auth.session.email || null,
      oldValues: { status: parentReq.status },
      newValues: {
        status: nextRequestStatus,
        completed_allocations: overallProgress.completed,
        total_required_allocations: overallProgress.totalRequired,
      },
      reason: `Sample Allotment saved for ${parentReq.request_number} (${overallProgress.completed}/${overallProgress.totalRequired} required categories allotted)`,
    });

    return noStoreJson({
      success: true,
      request: updatedReq,
      progress: overallProgress,
    });
  } catch (err: any) {
    console.error('POST /api/laboratory-requests/allocate error:', err);
    return noStoreJson({ success: false, error: err?.message || 'Internal server error' }, { status: 500 });
  }
}
