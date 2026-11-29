import { createClient } from '@supabase/supabase-js';
import { requireActiveUserSession } from '@/lib/auth/session';
import { noStoreJson } from '@/lib/auth/adminGuard';
import { insertAuditLog } from '@/lib/laboratory/auditHelper';

export const dynamic = 'force-dynamic';

function getSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
  if (!url || !key) throw new Error('Supabase environment variables missing');
  return createClient(url, key, { auth: { persistSession: false } });
}

// POST /api/laboratory-requests/allocate - Technical Manager allocates approved samples to active Testers
export async function POST(request: Request) {
  try {
    const auth = await requireActiveUserSession(request, ['technical_manager']);
    if (!auth.ok) return auth.response;

    const body = await request.json().catch(() => ({}));
    const requestId = String(body?.request_id || '').trim();
    const allocations = Array.isArray(body?.allocations) ? body.allocations : [];

    if (!requestId || allocations.length === 0) {
      return noStoreJson(
        { success: false, error: 'Request ID and at least one sample allocation are required.' },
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
          error: 'Work allocation is blocked until the Technical Manager completes and approves Feasibility Review.',
        },
        { status: 409 }
      );
    }

    // 2. Verify all assigned testers exist and are active Testers in user_role_assignments
    const testerIds = Array.from(new Set(allocations.map((a: any) => String(a?.assigned_tester_id || '').trim()).filter(Boolean)));
    if (testerIds.length === 0) {
      return noStoreJson({ success: false, error: 'Please select an active Tester for each sample.' }, { status: 400 });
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

    const nowIso = new Date().toISOString();
    const todayIso = nowIso.split('T')[0];

    for (const alloc of allocations) {
      const sampleId = String(alloc?.sample_id || '').trim();
      const testerId = String(alloc?.assigned_tester_id || '').trim();
      const assignmentDate = String(alloc?.assignment_date || todayIso).trim();
      const expectedDate = String(alloc?.expected_completion_date || '').trim();
      const instructions = typeof alloc?.special_instructions === 'string' ? alloc.special_instructions.trim() : null;

      if (!sampleId || !testerId || !expectedDate) {
        return noStoreJson(
          { success: false, error: 'Sample ID, Assigned Tester, and Expected Completion Date are mandatory.' },
          { status: 400 }
        );
      }

      if (!testerMap.has(testerId)) {
        return noStoreJson(
          { success: false, error: 'Selected assignee must be an active Tester account.' },
          { status: 400 }
        );
      }

      const { error: updSampleErr } = await supabase
        .from('laboratory_request_samples')
        .update({
          allocation_status: 'assigned',
          assigned_tester_id: testerId,
          assigned_tester_name: testerMap.get(testerId),
          assigned_by_id: auth.session.sub,
          assigned_by_name: auth.session.fullName || 'Technical Manager',
          assignment_date: assignmentDate,
          expected_completion_date: expectedDate,
          special_instructions: instructions || null,
          assigned_at: nowIso,
          updated_at: nowIso,
        })
        .eq('id', sampleId)
        .eq('request_id', requestId);

      if (updSampleErr) {
        return noStoreJson({ success: false, error: updSampleErr.message }, { status: 500 });
      }
    }

    // 3. Mark parent request as 'assigned'
    const { data: updatedReq, error: updReqErr } = await supabase
      .from('laboratory_service_requests')
      .update({ status: 'assigned', updated_at: nowIso })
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
      newValues: { status: 'assigned', allocated_samples: allocations.length },
      reason: `Allocated ${allocations.length} sample(s) for ${parentReq.request_number}`,
    });

    return noStoreJson({ success: true, request: updatedReq });
  } catch (err: any) {
    console.error('POST /api/laboratory-requests/allocate error:', err);
    return noStoreJson({ success: false, error: err?.message || 'Internal server error' }, { status: 500 });
  }
}
