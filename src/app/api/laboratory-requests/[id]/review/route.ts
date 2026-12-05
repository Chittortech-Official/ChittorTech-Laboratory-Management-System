import { createClient } from '@supabase/supabase-js';
import { requireActiveUserSession } from '@/lib/auth/session';
import { noStoreJson } from '@/lib/auth/adminGuard';
import { insertAuditLog } from '@/lib/laboratory/auditHelper';
import { isValidCalendarIsoDate } from '@/lib/laboratory/serviceRequestConstants';

export const dynamic = 'force-dynamic';

function getSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
  if (!url || !key) throw new Error('Supabase environment variables missing');
  return createClient(url, key, { auth: { persistSession: false } });
}

// POST /api/laboratory-requests/[id]/review - Technical Manager Feasibility Review
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireActiveUserSession(request, ['technical_manager']);
    if (!auth.ok) return auth.response;

    const { id } = await context.params;
    if (!id) {
      return noStoreJson({ success: false, error: 'Request ID is required.' }, { status: 400 });
    }

    const body = await request.json().catch(() => ({}));
    const action = body?.action as 'approve' | 'reject' | 'clarify';
    if (!['approve', 'reject', 'clarify'].includes(action)) {
      return noStoreJson({ success: false, error: 'Invalid review action. Use approve, reject, or clarify.' }, { status: 400 });
    }

    const rawReviewDate = typeof body?.review_date === 'string' ? body.review_date.trim() : '';
    if (action === 'approve') {
      if (!rawReviewDate || !isValidCalendarIsoDate(rawReviewDate)) {
        return noStoreJson(
          { success: false, error: 'A valid Date of Review (YYYY-MM-DD) is required before approving the request.' },
          { status: 400 }
        );
      }
    } else if (rawReviewDate && !isValidCalendarIsoDate(rawReviewDate)) {
      return noStoreJson(
        { success: false, error: 'Invalid Date of Review format. Use a valid YYYY-MM-DD calendar date.' },
        { status: 400 }
      );
    }
    const reviewDate = rawReviewDate || new Date().toISOString().split('T')[0];
    const manpower = body?.manpower_available;
    const equipment = body?.equipment_status;
    const reagents = body?.reagents_available;
    const conformityConfirmed = body?.conformity_confirmed;
    const outsourcing = body?.outsourcing_required;
    const methodDeviation = body?.method_deviation;
    const testWitnessConfirmed = body?.test_witness_confirmed;
    const remnantReturnConfirmed = body?.remnant_return_confirmed;
    const remarks = typeof body?.review_remarks === 'string' ? body.review_remarks.trim() : '';
    const conformitySpec = typeof body?.conformity_specification === 'string' ? body.conformity_specification.trim() : '';
    const conformityRule = typeof body?.conformity_decision_rule === 'string' ? body.conformity_decision_rule.trim() : '';

    if (
      !['Yes', 'No'].includes(manpower) ||
      !['OK', 'Not OK'].includes(equipment) ||
      !['Yes', 'No'].includes(reagents) ||
      !['Yes', 'No'].includes(conformityConfirmed) ||
      !['Yes', 'No'].includes(outsourcing) ||
      !['Yes', 'No'].includes(methodDeviation) ||
      !['Yes', 'No'].includes(testWitnessConfirmed) ||
      !['Yes', 'No'].includes(remnantReturnConfirmed)
    ) {
      return noStoreJson(
        { success: false, error: 'All eight feasibility review parameters must be selected.' },
        { status: 400 }
      );
    }

    if ((action === 'reject' || action === 'clarify') && remarks.length < 3) {
      return noStoreJson(
        { success: false, error: 'Remarks (min 3 characters) are mandatory when rejecting or returning a request for clarification.' },
        { status: 400 }
      );
    }

    if (action === 'approve') {
      const unavailableResources: string[] = [];
      if (manpower === 'No') unavailableResources.push('Manpower unavailable (No)');
      if (equipment === 'Not OK') unavailableResources.push('Test equipment status is Not OK');
      if (reagents === 'No') unavailableResources.push('Reagents / CRM / Chemicals unavailable (No)');
      if (unavailableResources.length > 0) {
        return noStoreJson(
          {
            success: false,
            error: `Cannot approve request while mandatory resources are unavailable: ${unavailableResources.join(', ')}. Use Reject Request or Return for Clarification instead.`,
          },
          { status: 400 }
        );
      }

      const hasDeviationOrOutsourcing = outsourcing === 'Yes' || methodDeviation === 'Yes';
      if (hasDeviationOrOutsourcing && remarks.length < 5) {
        return noStoreJson(
          {
            success: false,
            error:
              'Please document resolution/alternative arrangements or customer agreement in Remarks (min 5 characters) before approving with outsourcing or method deviations.',
          },
          { status: 400 }
        );
      }
      if (conformityConfirmed === 'Yes' && (!conformitySpec || !conformityRule)) {
        return noStoreJson(
          {
            success: false,
            error: 'Statement of Conformity requires specifying the applicable specification and agreed decision rule before approval.',
          },
          { status: 400 }
        );
      }
    }

    const supabase = getSupabase();
    const { data: existing, error: fetchErr } = await supabase
      .from('laboratory_service_requests')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (fetchErr || !existing) {
      return noStoreJson({ success: false, error: 'Laboratory service request not found.' }, { status: 404 });
    }

    if (existing.status === 'assigned') {
      return noStoreJson(
        { success: false, error: 'Work has already been allocated for this request.' },
        { status: 409 }
      );
    }

    if (existing.status === 'approved') {
      return noStoreJson(
        { success: false, error: 'Feasibility review has already been approved for this request.' },
        { status: 409 }
      );
    }

    if (existing.status === 'completed') {
      return noStoreJson(
        { success: false, error: 'This request has already been completed.' },
        { status: 409 }
      );
    }

    const nextStatus =
      action === 'approve' ? 'approved' : action === 'reject' ? 'rejected' : 'clarification_required';
    const nowIso = new Date().toISOString();
    const historyList = Array.isArray(existing.review_history) ? existing.review_history : [];
    const nextHistory = [
      ...historyList,
      {
        action,
        reviewer_id: auth.session.sub,
        reviewer_name: auth.session.fullName || 'Technical Manager',
        reviewer_role: auth.role,
        review_date: reviewDate,
        remarks: remarks || null,
        timestamp: nowIso,
      },
    ];

    const { data: updated, error: updErr } = await supabase
      .from('laboratory_service_requests')
      .update({
        status: nextStatus,
        review_date: reviewDate,
        reviewed_by_id: auth.session.sub,
        reviewed_by_name: auth.session.fullName || 'Technical Manager',
        reviewed_at: nowIso,
        manpower_available: manpower,
        equipment_status: equipment,
        reagents_available: reagents,
        conformity_confirmed: conformityConfirmed,
        conformity_specification: conformitySpec || null,
        conformity_decision_rule: conformityRule || null,
        outsourcing_required: outsourcing,
        method_deviation: methodDeviation,
        test_witness_confirmed: testWitnessConfirmed,
        remnant_return_confirmed: remnantReturnConfirmed,
        review_remarks: remarks || null,
        review_history: nextHistory,
        updated_at: nowIso,
      })
      .eq('id', id)
      .select()
      .single();

    if (updErr) {
      return noStoreJson({ success: false, error: updErr.message }, { status: 500 });
    }

    await insertAuditLog({
      supabase,
      recordId: id,
      sampleId: existing.request_number,
      action: 'UPDATE',
      actorRole: auth.role,
      changedById: auth.session.sub,
      changedByName: auth.session.fullName || 'Technical Manager',
      changedByEmail: auth.session.email || null,
      oldValues: { status: existing.status },
      newValues: { status: nextStatus },
      reason: remarks || `Feasibility review action: ${action}`,
    });

    return noStoreJson({ success: true, request: updated });
  } catch (err: any) {
    console.error('POST /api/laboratory-requests/[id]/review error:', err);
    return noStoreJson({ success: false, error: err?.message || 'Internal server error' }, { status: 500 });
  }
}

