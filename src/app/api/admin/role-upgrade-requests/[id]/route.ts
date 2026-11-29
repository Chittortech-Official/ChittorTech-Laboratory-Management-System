import { requireQaManagerAdmin, noStoreJson } from '@/lib/auth/adminGuard';
import { getAdminSupabaseClient, LAB_ROLE_LABELS, normalizeLabRole } from '@/lib/auth/roleStore';
import { insertAuditLog } from '@/lib/laboratory/auditHelper';
import { sendRoleUpgradeStatusEmail } from '@/lib/mail/mailer';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// POST /api/admin/role-upgrade-requests/[id] -> action: 'approve' | 'reject'
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireQaManagerAdmin(request);
    if (!auth.ok) return auth.response;

    const { id } = await context.params;
    if (!id || !UUID_RE.test(id)) {
      return noStoreJson({ success: false, error: 'Invalid role upgrade request ID.' }, { status: 400 });
    }

    const body = await request.json().catch(() => ({}));
    const action = typeof body?.action === 'string' ? body.action.trim().toLowerCase() : '';
    const reviewNote = typeof body?.reviewNote === 'string' ? body.reviewNote.trim().slice(0, 500) : null;

    if (action !== 'approve' && action !== 'reject') {
      return noStoreJson({ success: false, error: 'Action must be approve or reject.' }, { status: 400 });
    }

    const supabase = getAdminSupabaseClient();
    if (!supabase) {
      return noStoreJson({ success: false, error: 'Database admin service not configured.' }, { status: 500 });
    }

    if (action === 'approve') {
      // Pre-validate applicant's current role and one-step upgrade transition before atomic RPC
      const { data: reqRow, error: reqFetchErr } = await supabase
        .from('role_upgrade_requests')
        .select('id, user_id, full_name, email, existing_role, requested_role, status')
        .eq('id', id)
        .maybeSingle();

      if (reqFetchErr || !reqRow) {
        return noStoreJson({ success: false, error: 'Role upgrade request not found.' }, { status: 404 });
      }
      if (reqRow.status !== 'pending') {
        return noStoreJson({ success: false, error: `Request is already ${reqRow.status}.` }, { status: 409 });
      }
      if (reqRow.user_id === auth.session.sub) {
        return noStoreJson({ success: false, error: 'QA Manager cannot approve their own role upgrade request.' }, { status: 403 });
      }

      const validTransition =
        (reqRow.existing_role === 'tester' && reqRow.requested_role === 'technical_manager') ||
        (reqRow.existing_role === 'technical_manager' && reqRow.requested_role === 'qa_manager');
      if (!validTransition) {
        return noStoreJson({ success: false, error: 'Invalid role upgrade transition.' }, { status: 400 });
      }

      const { data: currentAssignment } = await supabase
        .from('user_role_assignments')
        .select('role, is_active, full_name')
        .eq('user_id', reqRow.user_id)
        .maybeSingle();

      if (!currentAssignment || currentAssignment.is_active === false) {
        return noStoreJson({ success: false, error: 'Target user account is missing or deactivated.' }, { status: 409 });
      }
      if (normalizeLabRole(currentAssignment.role) !== normalizeLabRole(reqRow.existing_role)) {
        return noStoreJson(
          {
            success: false,
            error: `Applicant's current role (${LAB_ROLE_LABELS[normalizeLabRole(currentAssignment.role)]}) no longer matches the requested baseline role.`,
          },
          { status: 409 }
        );
      }

      const { data: rpcRes, error: rpcErr } = await supabase.rpc('ct_approve_role_upgrade_request', {
        p_request_id: id,
        p_reviewer_id: auth.session.sub,
        p_reviewer_name: auth.session.fullName,
        p_review_note: reviewNote,
      });

      if (rpcErr) {
        const msg = rpcErr.message || 'Failed to approve role upgrade.';
        const status = msg.includes('FORBIDDEN') ? 403 : msg.includes('NOT_FOUND') ? 404 : msg.includes('CONFLICT') ? 409 : 400;
        return noStoreJson({ success: false, error: msg }, { status });
      }

      const prevLabel = LAB_ROLE_LABELS[normalizeLabRole(rpcRes?.previous_role)];
      const newLabel = LAB_ROLE_LABELS[normalizeLabRole(rpcRes?.new_role)];
      let emailSent = false;
      if (rpcRes?.email) {
        const mailRes = await sendRoleUpgradeStatusEmail({
          fullName: reqRow.full_name || currentAssignment.full_name || rpcRes.email.split('@')[0],
          email: rpcRes.email,
          previousRoleLabel: prevLabel,
          requestedRoleLabel: newLabel,
          status: 'approved',
          reviewNote,
        });
        emailSent = mailRes.success;
      }

      return noStoreJson({ success: true, result: rpcRes, emailSent });
    }

    // REJECT
    const { data: existing, error: fetchErr } = await supabase
      .from('role_upgrade_requests')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (fetchErr || !existing) {
      return noStoreJson({ success: false, error: 'Role upgrade request not found.' }, { status: 404 });
    }
    if (existing.status !== 'pending') {
      return noStoreJson({ success: false, error: `Request is already ${existing.status}.` }, { status: 409 });
    }

    const nowIso = new Date().toISOString();
    const { data: updated, error: updErr } = await supabase
      .from('role_upgrade_requests')
      .update({
        status: 'rejected',
        reviewed_by: auth.session.sub,
        reviewed_by_name: auth.session.fullName,
        review_note: reviewNote,
        reviewed_at: nowIso,
        updated_at: nowIso,
      })
      .eq('id', id)
      .eq('status', 'pending')
      .select('*')
      .single();

    if (updErr || !updated) {
      return noStoreJson({ success: false, error: 'Concurrent update conflict.' }, { status: 409 });
    }

    await insertAuditLog({
      supabase,
      recordId: id,
      sampleId: existing.email,
      action: 'ROLE_UPGRADE_REJECTED',
      actorRole: auth.role,
      changedById: auth.session.sub,
      changedByName: auth.session.fullName,
      changedByEmail: auth.session.email,
      oldValues: { status: 'pending' },
      newValues: { status: 'rejected' },
      reason: reviewNote || `Rejected role upgrade (${existing.existing_role} -> ${existing.requested_role})`,
    });

    const mailRes = await sendRoleUpgradeStatusEmail({
      fullName: existing.full_name || existing.email,
      email: existing.email,
      previousRoleLabel: LAB_ROLE_LABELS[normalizeLabRole(existing.existing_role)],
      requestedRoleLabel: LAB_ROLE_LABELS[normalizeLabRole(existing.requested_role)],
      status: 'rejected',
      reviewNote,
    });

    return noStoreJson({ success: true, request: updated, emailSent: mailRes.success });
  } catch {
    return noStoreJson({ success: false, error: 'Internal server error.' }, { status: 500 });
  }
}

