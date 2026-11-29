import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { requireActiveUserSession } from '@/lib/auth/session';
import { ApprovalAction, WorkflowStatus } from '@/types';
import { insertAuditLog } from '@/lib/laboratory/auditHelper';
import { validateWorkflowTransition } from '@/lib/laboratory/approvalWorkflow';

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

const ACTION_TO_AUDIT: Record<ApprovalAction, Parameters<typeof insertAuditLog>[0]['action']> = {
  submit: 'RECORD_SUBMITTED',
  resubmit: 'RECORD_RESUBMITTED',
  tech_approve: 'TECH_APPROVED',
  tech_return: 'TECH_RETURNED',
  qa_approve: 'RECORD_FINALIZED',
  qa_return: 'QA_RETURNED',
};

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

    // 2. Execute atomic row-locked transition via PostgreSQL RPC
    const { data: rpcResult, error: rpcError } = await supabase.rpc('ct_transition_lab_record_workflow', {
      p_record_id: id,
      p_action: action,
      p_actor_id: actorId,
      p_actor_name: actorName,
      p_actor_role: actorRole,
      p_expected_status: expectedStatus,
      p_expected_revision: expectedRevision,
      p_remarks: remarks,
    });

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
        code === 'FORBIDDEN' || code === 'SELF_APPROVAL' || code === 'SAME_APPROVER'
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

    // 3. Log immutable audit trail entry
    const updatedRecord = rpcResult.record;
    await insertAuditLog({
      supabase,
      recordId: id,
      sampleId: updatedRecord?.sample_id || existingRecord.sample_id,
      action: ACTION_TO_AUDIT[action],
      actorRole,
      changedById: actorId,
      changedByName: actorName,
      changedByEmail: actorEmail,
      oldValues: {
        workflow_status: existingRecord.workflow_status,
        revision_number: existingRecord.revision_number,
      },
      newValues: {
        workflow_status: updatedRecord?.workflow_status,
        revision_number: updatedRecord?.revision_number,
        is_locked: updatedRecord?.is_locked,
      },
      changedFields: null,
      reason: remarks || `Workflow transition: ${action}`,
    });

    return NextResponse.json({
      success: true,
      eventType: rpcResult.eventType,
      previousStatus: rpcResult.previousStatus,
      newStatus: rpcResult.newStatus,
      record: updatedRecord,
    });
  } catch (err: any) {
    console.error('POST /api/approvals/[id]/transition error:', err);
    return NextResponse.json({ success: false, error: err.message || 'Internal server error' }, { status: 500 });
  }
}
