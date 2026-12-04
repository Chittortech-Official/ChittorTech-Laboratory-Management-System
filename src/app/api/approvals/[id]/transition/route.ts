import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { requireActiveUserSession } from '@/lib/auth/session';
import { ApprovalAction, WorkflowStatus } from '@/types';
import { validateWorkflowTransition } from '@/lib/laboratory/approvalWorkflow';
import { validateAndBuildDefectDetails } from '@/lib/laboratory/defectTracking';

function getSupabase() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
  if (!supabaseUrl || !supabaseKey) {
    throw new Error('Supabase environment variables missing');
  }
  return createClient(supabaseUrl, supabaseKey, {
    auth: { persistSession: false },
  });
}

const VALID_ACTIONS = new Set<ApprovalAction>([
  'submit',
  'resubmit',
  'tech_approve',
  'tech_return',
  'qa_approve',
  'qa_return',
]);

// POST /api/approvals/[id]/transition - Atomic three-level workflow transition
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireActiveUserSession(request, ['tester', 'technical_manager', 'qa_manager']);
    if (!auth.ok) return auth.response;

    const { id } = await context.params;
    if (!id) {
      return NextResponse.json({ success: false, error: 'Record ID is required.' }, { status: 400 });
    }

    const body = await request.json().catch(() => ({}));
    const action = body?.action as ApprovalAction;
    const expectedStatus = (body?.expectedStatus || null) as WorkflowStatus | null;
    const expectedRevision =
      body?.expectedRevision !== undefined && body?.expectedRevision !== null
        ? Number(body.expectedRevision)
        : null;
    const remarks = typeof body?.remarks === 'string' ? body.remarks.trim() : null;

    if (!VALID_ACTIONS.has(action)) {
      return NextResponse.json({ success: false, error: 'Invalid workflow transition action.' }, { status: 400 });
    }

    if (!expectedStatus || expectedRevision === null || isNaN(expectedRevision)) {
      return NextResponse.json(
        {
          success: false,
          code: 'CONCURRENCY_PARAMS_REQUIRED',
          error: 'expectedStatus and expectedRevision are mandatory for workflow transitions.',
        },
        { status: 400 }
      );
    }

    const actorId = auth.session.sub;
    const actorName = auth.session.fullName || 'QA User';
    const actorEmail = auth.session.email || null;
    const actorRole = auth.role;

    const supabase = getSupabase();

    // 1. Pre-fetch record for server-side validation (also validates measurement completeness)
    const { data: existingRecord, error: fetchErr } = await supabase
      .from('laboratory_records')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (fetchErr || !existingRecord || existingRecord.is_deleted === true) {
      return NextResponse.json({ success: false, error: 'Laboratory record not found.' }, { status: 404 });
    }

    const precheck = validateWorkflowTransition({
      record: existingRecord,
      action,
      actorId,
      actorRole,
      expectedStatus,
      expectedRevision,
      remarks,
    });

    if (!precheck.valid) {
      return NextResponse.json(
        { success: false, code: precheck.code, error: precheck.error },
        { status: precheck.httpStatus }
      );
    }

    const isReturnAction = action === 'tech_return' || action === 'qa_return';
    let validatedDefects: any[] = [];
    if (isReturnAction) {
      const defectCheck = validateAndBuildDefectDetails(body?.defectDetails, existingRecord);
      if (!defectCheck.valid) {
        return NextResponse.json(
          { success: false, code: 'INVALID_DEFECT_DETAILS', error: defectCheck.error },
          { status: 400 }
        );
      }
      validatedDefects = defectCheck.items;
    }

    // 2. Execute atomic row-locked transition via PostgreSQL RPC
    //    (Validates actor identity/role/active status in user_role_assignments and writes
    //     both laboratory_approval_events and laboratory_audit_logs in the same transaction)
    let { data: rpcResult, error: rpcError } = await supabase.rpc('ct_transition_lab_record_workflow', {
      p_record_id: id,
      p_action: action,
      p_actor_id: actorId,
      p_actor_name: actorName,
      p_actor_role: actorRole,
      p_expected_status: expectedStatus,
      p_expected_revision: expectedRevision,
      p_remarks: remarks,
      p_actor_email: actorEmail,
      p_defect_details: validatedDefects.length > 0 ? validatedDefects : null,
    });

    // Backward-compatible fallback ONLY when no structured defect details would be lost
    const isMissing10ArgRpc =
      Boolean(rpcError) &&
      (rpcError?.code === 'PGRST202' ||
        Boolean(rpcError?.message?.includes('p_defect_details')) ||
        Boolean(rpcError?.message?.includes('ct_transition_lab_record_workflow')));

    if (isMissing10ArgRpc && validatedDefects.length > 0) {
      return NextResponse.json(
        {
          success: false,
          code: 'STEP4_1_MIGRATION_REQUIRED',
          error:
            'Parameter-level defect tracking requires supabase/step4_1_defect_tracking_migration.sql to be applied first. Record status was not changed.',
        },
        { status: 503 }
      );
    }

    if (isMissing10ArgRpc && validatedDefects.length === 0) {
      const fallbackRes = await supabase.rpc('ct_transition_lab_record_workflow', {
        p_record_id: id,
        p_action: action,
        p_actor_id: actorId,
        p_actor_name: actorName,
        p_actor_role: actorRole,
        p_expected_status: expectedStatus,
        p_expected_revision: expectedRevision,
        p_remarks: remarks,
        p_actor_email: actorEmail,
      });
      rpcResult = fallbackRes.data;
      rpcError = fallbackRes.error;
    }

    if (rpcError) {
      if (rpcError.code === 'PGRST202' || rpcError.message?.includes('ct_transition_lab_record_workflow')) {
        return NextResponse.json(
          {
            success: false,
            error:
              'Step 4 database migration has not been applied yet. Please run supabase/step4_laboratory_approval_migration.sql in the Supabase SQL Editor.',
          },
          { status: 503 }
        );
      }
      console.error('Workflow transition RPC error:', rpcError);
      return NextResponse.json({ success: false, error: rpcError.message }, { status: 500 });
    }

    if (!rpcResult?.ok) {
      const code = rpcResult?.code || 'TRANSITION_REJECTED';
      const status =
        code === 'FORBIDDEN' ||
        code === 'SELF_APPROVAL' ||
        code === 'SAME_APPROVER' ||
        code === 'UNAUTHORIZED_ACTOR' ||
        code === 'ACCOUNT_DEACTIVATED' ||
        code === 'ROLE_MISMATCH'
          ? 403
          : code === 'RECORD_LOCKED'
          ? 423
          : code === 'REMARKS_REQUIRED'
          ? 400
          : code === 'NOT_FOUND'
          ? 404
          : 409;
      return NextResponse.json(
        { success: false, code, error: rpcResult?.error || 'Workflow transition rejected.' },
        { status }
      );
    }

    // 3. Sync sample category testing status & completion dates if linked to a Service Request Sample
    if (existingRecord.request_sample_id && existingRecord.bench_form_type) {
      const isMech = existingRecord.bench_form_type === 'mechanical';
      const statusMap: Record<string, string> = {
        submit: 'submitted',
        resubmit: 'submitted',
        tech_approve: 'tech_approved',
        tech_return: 'returned',
        qa_return: 'returned',
        qa_approve: 'completed',
      };
      const nextCatStatus = statusMap[action];
      if (nextCatStatus) {
        const { data: sampleRow } = await supabase
          .from('laboratory_request_samples')
          .select('*')
          .eq('id', existingRecord.request_sample_id)
          .maybeSingle();

        if (sampleRow) {
          const patch: Record<string, any> = isMech
            ? { mechanical_testing_status: nextCatStatus }
            : { chemical_testing_status: nextCatStatus };

          const nextChem = isMech ? sampleRow.chemical_testing_status : nextCatStatus;
          const nextMech = isMech ? nextCatStatus : sampleRow.mechanical_testing_status;
          const needsChem = (sampleRow.chemical_tests?.length || 0) > 0;
          const needsMech = (sampleRow.mechanical_tests?.length || 0) > 0;
          const allDone =
            (needsChem || needsMech) &&
            (!needsChem || nextChem === 'completed') &&
            (!needsMech || nextMech === 'completed');

          if (allDone) {
            patch.allocation_status = 'completed';
            const completionDates = [
              sampleRow.chemical_date_of_testing_complete,
              sampleRow.mechanical_date_of_testing_complete,
              existingRecord.testing_completed_date,
            ].filter(Boolean) as string[];
            patch.date_of_testing_complete =
              completionDates.length > 0 ? completionDates.sort().slice(-1)[0] : new Date().toISOString().slice(0, 10);
          } else {
            patch.allocation_status = 'in_progress';
          }

          await supabase
            .from('laboratory_request_samples')
            .update(patch)
            .eq('id', sampleRow.id);

          if (action === 'qa_approve' && existingRecord.request_id) {
            const { error: compErr } = await supabase.rpc('ct_try_complete_service_request', {
              p_request_id: existingRecord.request_id,
            });
            if (compErr && compErr.code !== 'PGRST202') {
              console.warn('ct_try_complete_service_request warning:', compErr.message);
            }
          }
        }
      }
    }

    return NextResponse.json({
      success: true,
      eventType: rpcResult.eventType,
      previousStatus: rpcResult.previousStatus,
      newStatus: rpcResult.newStatus,
      record: rpcResult.record,
    });
  } catch (err: any) {
    console.error('POST /api/approvals/[id]/transition error:', err);
    return NextResponse.json({ success: false, error: err.message || 'Internal server error' }, { status: 500 });
  }
}
